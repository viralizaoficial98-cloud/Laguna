/**
 * Lembretes de quotas (Pagamentos e comprovativos → Em atraso / Pendentes → "Enviar lembrete").
 *
 * Percurso: clique → POST /api/reminders → validação (permissão, quota com saldo, morador e contacto) →
 * notificação no portal ao morador (sempre que a fracção tem morador activo) → email pelo SMTP configurado.
 *
 * Estado do email devolvido (estado real do serviço):
 *  - enviado          o servidor SMTP aceitou a mensagem;
 *  - em_fila          falha temporária (ligação, 4xx): nova tentativa automática pela execução agendada;
 *  - falhou           recusa definitiva (5xx) ou tentativas esgotadas;
 *  - sem_contacto     o morador não tem email válido;
 *  - nao_configurado  SMTP não configurado (só a notificação no portal é entregue).
 * Duplicados: a chave do pedido (clientKey, única na base de dados) torna o duplo clique/reenvio idempotente;
 * um novo lembrete para a mesma quota só é aceite depois de REPEAT_MINUTES.
 */
import type { Session } from "@/types";
import { prisma } from "../db";
import { ActionError } from "../errors";
import { mailEnabled, sendMail } from "../mailer";
import { auditLog, mid, requirePerm, withWrite } from "./common";
import { formatQuarter } from "@/lib/utils";

export const REPEAT_MINUTES = 10;
const MAX_ATTEMPTS = 5;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const kz = (v: number) => `${new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v)} Kz`;
export const maskEmail = (e?: string | null) => (e ? e.replace(/^(.).*?(@.*)$/, (_, a: string, b: string) => `${a}***${b}`) : null);

type ReminderRow = Awaited<ReturnType<typeof prisma.quotaReminder.findFirstOrThrow>>;

function view(r: ReminderRow, extra: Record<string, unknown> = {}) {
  return {
    id: r.id,
    quotaId: r.quotaId,
    apartmentId: r.apartmentId,
    recipient: maskEmail(r.recipient),
    amount: Number(r.amount),
    portal: r.notificationId ? "entregue" : "sem_morador",
    email: r.emailStatus,
    attempts: r.attempts,
    error: r.lastError ?? undefined,
    createdAt: r.createdAt.toISOString(),
    sentAt: r.sentAt?.toISOString(),
    requestedBy: r.requestedBy,
    ...extra,
  };
}

/** Erro SMTP temporário (repetir) vs. definitivo. */
function transient(e: unknown) {
  const err = e as { responseCode?: number; code?: string };
  if (err?.responseCode) return err.responseCode < 500;
  return ["ECONNECTION", "ETIMEDOUT", "ESOCKET", "ECONNREFUSED", "EDNS", "ECONNRESET"].includes(String(err?.code ?? "")) || !err?.code;
}

async function deliver(id: string) {
  const r = await prisma.quotaReminder.findUniqueOrThrow({ where: { id } });
  if (r.emailStatus !== "em_fila" || !r.recipient) return r;
  const quota = await prisma.quota.findUnique({ where: { id: r.quotaId } });
  const apt = await prisma.apartment.findUnique({ where: { id: r.apartmentId } });
  const subject = `Lembrete de quota — Bloco ${apt?.block} · ${apt?.number} — ${quota ? formatQuarter(quota.period) : ""}`;
  const text = [
    "Caro(a) morador(a),",
    "",
    `Lembramos que a quota do condomínio de ${quota ? formatQuarter(quota.period) : "—"} da fracção Bloco ${apt?.block} · ${apt?.number} tem um saldo em aberto de ${kz(Number(r.amount))}${quota ? ` (data limite: ${quota.dueDate.toISOString().slice(0, 10)})` : ""}.`,
    "Pode consultar a quota e submeter o comprovativo no portal, em Minhas Quotas.",
    "Se já efectuou o pagamento, ignore esta mensagem.",
    "",
    "A Administração do Residencial Laguna",
  ].join("\n");
  try {
    await sendMail(r.recipient, subject, text);
    return prisma.quotaReminder.update({ where: { id }, data: { emailStatus: "enviado", sentAt: new Date(), attempts: r.attempts + 1, lastError: null, nextAttemptAt: null } });
  } catch (e) {
    const msg = (e instanceof Error ? e.message : String(e)).slice(0, 480);
    const again = transient(e) && r.attempts + 1 < MAX_ATTEMPTS;
    // não registar o endereço nem o conteúdo nos logs técnicos
    console.warn(`[lembretes] envio ${again ? "adiado" : "falhou"} (${id}): ${(e as { code?: string; responseCode?: number }).code ?? (e as { responseCode?: number }).responseCode ?? "erro"}`);
    return prisma.quotaReminder.update({
      where: { id },
      data: { emailStatus: again ? "em_fila" : "falhou", attempts: r.attempts + 1, lastError: msg, nextAttemptAt: again ? new Date(Date.now() + 15 * 60_000 * (r.attempts + 1)) : null },
    });
  }
}

export async function sendQuotaReminder(sess: Session, input: { quotaId?: string; clientKey?: string }) {
  requirePerm(sess, "quotas.manage");
  const clientKey = String(input.clientKey ?? "");
  if (!/^[a-z0-9]{8,64}$/i.test(clientKey)) throw new ActionError("Pedido inválido (chave em falta).", 400);
  if (!input.quotaId) throw new ActionError("Indique a quota.", 400);

  const created = await withWrite(async (tx) => {
    const same = await tx.quotaReminder.findUnique({ where: { clientKey } });
    if (same) return { row: same, repeated: true };
    const quota = await tx.quota.findUnique({ where: { id: input.quotaId } });
    if (!quota) throw new ActionError("Quota inexistente.", 404);
    const due = Math.round((Number(quota.amount) - Number(quota.paidAmount)) * 100) / 100;
    if (due <= 0 || quota.status === "pago") throw new ActionError("Esta quota já está paga — não é enviado lembrete.", 409);
    const recent = await tx.quotaReminder.findFirst({ where: { quotaId: quota.id, createdAt: { gte: new Date(Date.now() - REPEAT_MINUTES * 60_000) } }, orderBy: { createdAt: "desc" } });
    if (recent) throw new ActionError(`Já foi enviado um lembrete para esta quota às ${recent.createdAt.toLocaleTimeString("pt-PT", { timeZone: "Africa/Luanda", hour: "2-digit", minute: "2-digit" })} (${recent.emailStatus}). Aguarde ${REPEAT_MINUTES} minutos para repetir.`, 409, { previous: view(recent) });
    const apt = await tx.apartment.findUnique({ where: { id: quota.apartmentId } });
    const resident =
      (apt?.residentId ? await tx.resident.findFirst({ where: { id: apt.residentId, status: "activo" } }) : null) ?? (await tx.resident.findFirst({ where: { apartmentId: quota.apartmentId, status: "activo" } }));
    const email = resident?.email?.trim() || null;
    const id = mid("rem");
    let notificationId: string | null = null;
    if (resident) {
      notificationId = `ntf_${id}`;
      await tx.notification.create({
        data: {
          id: notificationId,
          title: "Lembrete de quota em aberto",
          body: `${formatQuarter(quota.period)} · Bloco ${apt?.block} · ${apt?.number} — saldo ${kz(due)} (data limite ${quota.dueDate.toISOString().slice(0, 10)}).`,
          at: new Date(),
          read: false,
          roles: JSON.stringify(["morador"]),
          href: "/painel/minhas-quotas",
          residentId: resident.id,
        },
      });
    }
    const emailStatus = !resident || !email || !EMAIL_RE.test(email) ? "sem_contacto" : !mailEnabled() ? "nao_configurado" : "em_fila";
    const row = await tx.quotaReminder.create({
      data: { id, clientKey, quotaId: quota.id, apartmentId: quota.apartmentId, residentId: resident?.id ?? null, recipient: emailStatus === "sem_contacto" ? null : email, amount: due.toFixed(2), emailStatus, notificationId, requestedBy: sess.name, nextAttemptAt: emailStatus === "em_fila" ? new Date() : null },
    });
    await auditLog(tx, sess, "Lembrete de quota", "quota", quota.id, `${apt ? `Bloco ${apt.block} · ${apt.number}` : quota.apartmentId} · ${quota.period} · ${due.toFixed(2)} Kz · portal: ${notificationId ? "notificado" : "sem morador"} · email: ${emailStatus}`);
    return { row, repeated: false };
  });

  const final = created.repeated || created.row.emailStatus !== "em_fila" ? created.row : await deliver(created.row.id);
  const quota = await prisma.quota.findUnique({ where: { id: final.quotaId } });
  const apt = await prisma.apartment.findUnique({ where: { id: final.apartmentId } });
  return view(final, { repeated: created.repeated, apartment: apt ? `Bloco ${apt.block} · ${apt.number}` : final.apartmentId, period: quota ? formatQuarter(quota.period) : undefined });
}

/** Últimos lembretes (para mostrar o estado junto de cada quota). */
export async function listReminders(sess: Session) {
  requirePerm(sess, "quotas.manage");
  const rows = await prisma.quotaReminder.findMany({ orderBy: { createdAt: "desc" }, take: 500 });
  return rows.map((r) => view(r));
}

/** Novas tentativas dos lembretes em fila (chamado pela execução agendada). */
export async function retryQueuedReminders(now = new Date()) {
  const due = await prisma.quotaReminder.findMany({ where: { emailStatus: "em_fila", nextAttemptAt: { lte: now } }, take: 50 });
  let sent = 0;
  for (const r of due) if ((await deliver(r.id)).emailStatus === "enviado") sent++;
  return { processed: due.length, sent };
}
