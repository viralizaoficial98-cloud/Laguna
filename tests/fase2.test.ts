/**
 * Testes de integração da fase 2 contra um servidor em execução e uma base de dados de TESTE.
 * Dados FICTÍCIOS. Os lembretes usam um servidor SMTP falso local (o Next.js tem de arrancar com
 * SMTP_HOST=127.0.0.1 SMTP_PORT=2525 SMTP_FROM=teste@laguna.test):
 *
 *   SMTP_HOST=127.0.0.1 SMTP_PORT=2525 npx next start -p 3100   (base de teste)
 *   BASE_URL=http://localhost:3100 npm run test:fase2
 *
 * O servidor SMTP falso aceita os destinatários, recusa definitivamente (550) os que contêm "rejeita" e
 * temporariamente (451) os que contêm "temporario".
 */
import "dotenv/config";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { emitDueQuotas } from "@/server/jobs/quota-emission";
import { BASE, Client, activate, counts, ok, pw, signaturePng } from "./helpers";

const key = () => randomBytes(10).toString("hex");
/** Conta notificações por prefixo exacto (em LIKE o "_" é coringa). */
const countPrefix = async (prefix: string) => (await prisma.notification.findMany({ where: { id: { startsWith: prefix } }, select: { id: true } })).filter((n) => n.id.startsWith(prefix)).length;
const received: string[] = [];

/** Servidor SMTP mínimo (ensaio). */
function fakeSmtp(port = 2525) {
  const server = net.createServer((sock) => {
    let data = false;
    sock.write("220 laguna-teste ESMTP\r\n");
    let buf = "";
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data) {
          if (line === ".") {
            data = false;
            sock.write("250 OK queued\r\n");
          }
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") sock.write("250-laguna-teste\r\n250 SIZE 10000000\r\n");
        else if (cmd === "MAIL") sock.write("250 OK\r\n");
        else if (cmd === "RCPT") {
          if (line.includes("rejeita")) sock.write("550 5.1.1 Destinatário inexistente\r\n");
          else if (line.includes("temporario")) sock.write("451 4.3.0 Tente mais tarde\r\n");
          else {
            received.push(line);
            sock.write("250 OK\r\n");
          }
        } else if (cmd === "DATA") {
          data = true;
          sock.write("354 Fim com .\r\n");
        } else if (cmd === "QUIT") {
          sock.write("221 Adeus\r\n");
          sock.end();
        } else if (cmd === "RSET" || cmd === "NOOP") sock.write("250 OK\r\n");
        else sock.write("502 Não suportado\r\n");
      }
    });
  });
  return new Promise<net.Server>((resolve) => server.listen(port, "127.0.0.1", () => resolve(server)));
}

async function main() {
  console.log(`Servidor: ${BASE}\n`);
  const smtp = await fakeSmtp();
  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    ok(`login — ${u.role}`, (await C[u.role].login(u.email, p)).status === 200);
  }
  const [adm, ges, fin, mor, por] = (["administrador", "gestor", "financeiro", "morador", "porteiro"] as const).map((r) => C[r]);

  // ————— 2. Pagamento presencial —————
  console.log("\n2 Pagamento presencial: quotas elegíveis e validação no servidor");
  // caso "sem saldo em aberto": fracção fictícia de teste com todas as quotas liquidadas
  const settled = await prisma.apartment.findFirstOrThrow({ where: { id: "apt_10_102" } });
  // liquidadas com pagamentos reais (mantém a integridade quotas ↔ pagamentos verificada por db:verify)
  for (const q of await prisma.quota.findMany({ where: { apartmentId: settled.id } })) {
    const due = Math.round((Number(q.amount) - Number(q.paidAmount)) * 100) / 100;
    if (due > 0 && q.status !== "em_analise") await fin.action("registerPayment", { quotaId: q.id, apartmentId: settled.id, amount: due, method: "transferencia", paidAt: "2026-12-01", validate: true, clientKey: key() });
  }
  const state = await fin.state();
  const quotas = state.quotas as unknown as { id: string; apartmentId: string; amount: number; paidAmount: number; status: string; period: string }[];
  const payments = state.payments as unknown as { quotaId: string; status: string }[];
  const byApt = new Map<string, typeof quotas>();
  quotas.forEach((q) => byApt.set(q.apartmentId, [...(byApt.get(q.apartmentId) ?? []), q]));
  const eligible = (aptId: string) => (byApt.get(aptId) ?? []).filter((q) => q.status !== "pago" && q.amount - q.paidAmount > 0);
  const multi = [...byApt.keys()].find((a) => eligible(a).length >= 3 && eligible(a).some((q) => q.period < "2026-T4") && eligible(a).every((q) => !payments.some((p) => p.quotaId === q.id && p.status === "em_analise")))!;
  const partialApt = [...byApt.keys()].find((a) => eligible(a).some((q) => q.status === "parcial"));
  const noneApt = byApt.has(settled.id) && !eligible(settled.id).length ? settled.id : undefined;
  ok("fracção com várias quotas elegíveis (inclui períodos anteriores)", !!multi && eligible(multi).length >= 3 && eligible(multi).some((q) => q.period < "2026-T4"), multi);
  ok("fracção com quota parcialmente paga elegível", !!partialApt && eligible(partialApt!).some((q) => q.status === "parcial" && q.paidAmount > 0));
  ok("fracção sem saldo em aberto: lista vazia", !!noneApt && eligible(noneApt!).length === 0);
  const target = eligible(multi)[0];
  const wrongApt = [...byApt.keys()].find((a) => a !== multi)!;
  const wrong = await fin.action("registerPayment", { quotaId: target.id, apartmentId: wrongApt, amount: 1000, method: "numerario", paidAt: new Date().toISOString().slice(0, 10), clientKey: key() });
  ok("servidor recusa quota que não pertence à fracção", wrong.status === 422 && String(wrong.data.error).includes("não pertence"), `${wrong.status} ${wrong.text.slice(0, 160)}`);
  const good = await fin.action("registerPayment", { quotaId: target.id, apartmentId: multi, amount: 1000, method: "numerario", paidAt: new Date().toISOString().slice(0, 10), validate: true, clientKey: key() });
  ok("pagamento parcial registado na quota da fracção", good.status === 200, good.text.slice(0, 160));
  const paidQuota = quotas.find((q) => q.status === "pago")!;
  ok("quota sem saldo recusada no servidor", (await fin.action("registerPayment", { quotaId: paidQuota.id, apartmentId: paidQuota.apartmentId, amount: 1, method: "numerario", paidAt: "2026-12-01", clientKey: key() })).status === 422);
  ok("morador não regista pagamentos presenciais", (await mor.action("registerPayment", { quotaId: target.id, apartmentId: multi, amount: 1, method: "numerario", paidAt: "2026-12-01", clientKey: key() })).status === 403);

  // ————— 6. Reservas —————
  console.log("\n6 Reservas: dias indisponíveis validados no servidor");
  const halls = (await mor.state()).halls as unknown as { id: string; active: boolean }[];
  const hall = halls.filter((h) => h.active)[0];
  const d = new Date();
  d.setUTCDate(d.getUTCDate() + 200 + Math.floor(Math.random() * 300));
  const day = d.toISOString().slice(0, 10);
  const req = (hallId: string) => ({ hallId, date: day, startTime: "15:00", endTime: "20:00", eventType: "Aniversário", eventName: "Evento fictício", expectedGuests: 10, guests: [] });
  const r1 = await mor.action("requestReservation", req(hall.id));
  ok("dia livre: pedido aceite (fica indisponível)", r1.status === 200, r1.text.slice(0, 160));
  const r2 = await mor.action("requestReservation", req(hall.id));
  ok("dia indisponível: pedido recusado pelo servidor", r2.status >= 400 && r2.status < 500, `${r2.status}`);
  const other = halls.filter((h) => h.active)[1];
  if (other) ok("outro salão no mesmo dia continua livre", (await mor.action("requestReservation", req(other.id))).status === 200);

  // ————— 7. Recibos com assinatura gráfica —————
  console.log("\n7 Recibos: assinatura gráfica");
  const form = new FormData();
  form.append("file", new File([new Uint8Array(signaturePng())], "assinatura.png", { type: "image/png" }));
  form.append("displayName", "Responsável Fictício");
  form.append("title", "O Administrador");
  ok("Administrador carrega assinatura gráfica", (await adm.req("/api/signature", { method: "POST", body: form })).status === 201);
  const sig = await prisma.signature.findFirstOrThrow({ where: { userId: "usr_jose_leiria", active: true } });
  // dois pagamentos validados novos (recibos por emitir) — o teste pode ser repetido na mesma base
  for (const q of eligible(multi).slice(1, 3)) await fin.action("registerPayment", { quotaId: q.id, apartmentId: multi, amount: 500, method: "numerario", paidAt: "2026-12-01", validate: true, clientKey: key() });
  const approved = await prisma.payment.findMany({ where: { status: "aprovado", receiptNumber: { not: null }, receiptSignature: null }, orderBy: { submittedAt: "desc" }, take: 3 });
  const legacy = await prisma.payment.findFirst({ where: { receiptSignature: { contains: "legacy" } } });
  ok("há recibos novos para emitir e recibos antigos preservados", approved.length >= 2 && !!legacy);
  let info = await fin.req(`/api/receipts/${approved[0].id}`);
  ok("sem autorização de uso: nenhuma assinatura disponível (instrução no fluxo)", info.status === 200 && (info.data.signers as unknown[]).length === 0);
  const noSig = await fin.req(`/api/receipts/${approved[0].id}`, { method: "POST", json: { signatureId: null } });
  ok("emissão sem assinatura configurada: versão fixada sem assinatura gráfica", noSig.status === 200 && (noSig.data.issued as { signatureId: null }).signatureId === null);
  ok("financeiro não pode autorizar usos de assinatura (signature.manage)", (await fin.req("/api/signature", { method: "PATCH", json: { uses: { receipts: true } } })).status === 403);
  ok("titular autoriza a assinatura gráfica em recibos e circulares", (await adm.req("/api/signature", { method: "PATCH", json: { uses: { receipts: true, circulars: true } } })).status === 200);
  info = await fin.req(`/api/receipts/${approved[1].id}`);
  ok("assinatura autorizada disponível para seleccionar", (info.data.signers as { id: string }[]).some((s) => s.id === sig.id));
  ok("pré-visualização da assinatura autorizada (gestão)", (await fin.req(`/api/signatures/${sig.id}/image?use=receipts`)).headers.get("content-type") === "image/png");
  const issued = await fin.req(`/api/receipts/${approved[1].id}`, { method: "POST", json: { signatureId: sig.id } });
  ok("emissão com assinatura gráfica", issued.status === 200 && (issued.data.issued as { signatureId: string }).signatureId === sig.id);
  const again = await fin.req(`/api/receipts/${approved[1].id}`, { method: "POST", json: { signatureId: null } });
  ok("versão emitida preservada (nova emissão não altera)", (again.data.issued as { signatureId: string }).signatureId === sig.id && again.data.created === false);
  ok("imagem da versão emitida servida à gestão", (await fin.req(`/api/receipts/${approved[1].id}/signature`)).headers.get("content-type") === "image/png");
  const p1 = await prisma.payment.findUniqueOrThrow({ where: { id: approved[1].id } });
  const owner = p1.residentId ? await prisma.user.findFirst({ where: { residentId: p1.residentId } }) : null;
  ok("morador de outra fracção não acede ao recibo", (await mor.req(`/api/receipts/${approved[1].id}`)).status === 403 || owner?.email === "manuel.muenho@residenciallaguna.ao");
  ok("Portaria sem acesso ao recibo nem à imagem", (await por.req(`/api/receipts/${approved[1].id}`)).status === 403 && (await por.req(`/api/receipts/${approved[1].id}/signature`)).status === 403);
  ok("Portaria não vê assinaturas disponíveis", (await por.req("/api/signatures/available?use=receipts")).status === 403);
  ok("recibo antigo mantém-se sem assinatura gráfica", ((await fin.req(`/api/receipts/${legacy!.id}`)).data.issued as { legacy?: boolean }).legacy === true);
  const demoApt = "apt_06_201";
  const demoQuota = eligible(demoApt).find((q) => !payments.some((p) => p.quotaId === q.id && p.status === "em_analise"));
  if (demoQuota) await fin.action("registerPayment", { quotaId: demoQuota.id, apartmentId: demoApt, amount: 100, method: "numerario", paidAt: "2026-12-01", validate: true, clientKey: key() });
  const morPay = await prisma.payment.findFirst({ where: { OR: [{ residentId: "res_demo" }, { apartmentId: demoApt }], status: "aprovado", receiptNumber: { not: null }, receiptSignature: null }, orderBy: { submittedAt: "desc" } });
  if (morPay) {
    const mi = await mor.req(`/api/receipts/${morPay.id}`, { method: "POST", json: {} });
    ok("morador descarrega o seu recibo (assinatura autorizada aplicada)", mi.status === 200 && (mi.data.issued as { signatureId: string }).signatureId === sig.id);
    ok("morador obtém a imagem do seu recibo", (await mor.req(`/api/receipts/${morPay.id}/signature`)).status === 200);
  } else console.log("  ℹ morador de demonstração sem recibo por emitir — passo ignorado");

  // ————— 10. Circulares —————
  console.log("\n10 Circulares: assinatura gráfica");
  const circId = `cir_t${key().slice(0, 8)}`;
  const seq = 500 + Math.floor(Math.random() * 400);
  const circ = { id: circId, sequence: seq, year: 2026, number: `${seq}/ADMLR/2026`, subject: "Circular de teste", body: "Texto de teste da circular com mais de vinte caracteres.", date: "2026-12-16", status: "rascunho", recipients: { mode: "seleccao", blocks: { "06": [] }, listInBody: true }, author: "Teste", authorTitle: "O Administrador", updatedAt: new Date().toISOString() };
  ok("rascunho gravado", (await adm.action("saveCircular", circ)).status === 200);
  ok("financeiro não aplica assinaturas em circulares", (await fin.req(`/api/circulars/${circId}/signature`, { method: "POST", json: { signatureId: sig.id } })).status === 403);
  ok("assinatura gráfica aplicada ao rascunho", (await adm.req(`/api/circulars/${circId}/signature`, { method: "POST", json: { signatureId: sig.id } })).status === 200);
  const notifBefore = await countPrefix(`ntf_pub_c_${circId}`);
  ok("rascunho não gera notificações", notifBefore === 0);
  ok("circular publicada", (await adm.action("saveCircular", { ...circ, status: "publicada", publishedAt: new Date().toISOString() })).status === 200);
  ok("após publicar a assinatura fica fixa", (await adm.req(`/api/circulars/${circId}/signature`, { method: "POST", json: { signatureId: null } })).status === 409);
  const morInfo = await mor.req(`/api/circulars/${circId}/signature`);
  ok("morador destinatário (Bloco 06) vê a assinatura da circular publicada", morInfo.status === 200 && (morInfo.data.signature as { signatureId: string }).signatureId === sig.id && (await mor.req(`/api/circulars/${circId}/signature/image`)).status === 200);
  const circ2 = { ...circ, id: `${circId}b`, sequence: seq + 1, number: `${seq + 1}/ADMLR/2026`, recipients: { mode: "seleccao", blocks: { "01": [] }, listInBody: true }, status: "publicada" };
  await adm.action("saveCircular", circ2);
  ok("morador não destinatário não acede à assinatura", (await mor.req(`/api/circulars/${circ2.id}/signature/image`)).status === 403);

  // ————— 11. Notificações —————
  console.log("\n11 Notificações de publicações");
  const residents06 = (await prisma.resident.findMany({ where: { status: "activo" } })).filter((r) => r.apartmentId?.startsWith("apt_06_")).length;
  const n1 = await countPrefix(`ntf_pub_c_${circId}_`);
  ok("uma notificação por morador do Bloco 06", n1 === residents06, `${n1} vs ${residents06}`);
  await adm.action("saveCircular", { ...circ, status: "publicada", subject: "Circular de teste (editada)" });
  ok("editar a circular publicada não duplica", (await countPrefix(`ntf_pub_c_${circId}_`)) === n1);
  const ms = await mor.state();
  const mine = (ms.notifications as unknown as { id: string; read: boolean; href: string; title: string }[]).find((n) => n.id === `ntf_pub_c_${circId}_res_demo`);
  ok("notificação visível no painel do morador, não lida, com ligação directa", !!mine && !mine.read && mine.href === `/painel/circulares/ver?id=${circId}` && mine.title.includes(`${seq}/ADMLR/2026`));
  ok("morador não destinatário não recebe a notificação de outro bloco", !(ms.notifications as unknown as { id: string }[]).some((n) => n.id.startsWith(`ntf_pub_c_${circ2.id}_`)));
  await mor.action("markNotificationsRead", [mine?.id]);
  const after = ((await mor.state()).notifications as unknown as { id: string; read: boolean }[]).find((n) => n.id === mine?.id);
  ok("marcar como lida", after?.read === true);
  const noticeId = `not_t${key().slice(0, 8)}`;
  const notice = { id: noticeId, title: "Comunicado fictício", body: "Teste de notificação", category: "Geral", date: "2026-12-16", visibility: "moradores", status: "rascunho", author: "Teste", updatedAt: new Date().toISOString() };
  await ges.action("saveNotice", notice);
  ok("comunicado em rascunho não notifica", (await countPrefix(`ntf_pub_n_${noticeId}`)) === 0);
  await ges.action("saveNotice", { ...notice, status: "publicado", publishedAt: new Date().toISOString() });
  const nn = await countPrefix(`ntf_pub_n_${noticeId}`);
  ok("comunicado publicado notifica todos os moradores activos", nn > 50);
  await ges.action("saveNotice", { ...notice, status: "retirado" });
  await ges.action("saveNotice", { ...notice, status: "publicado" });
  ok("republicar não duplica", (await countPrefix(`ntf_pub_n_${noticeId}`)) === nn);

  // ————— 8. Lembretes —————
  console.log("\n8 Lembretes de quotas");
  // quotas de fracções diferentes, sem lembrete recente (o teste pode ser repetido na mesma base)
  const recent = new Set((await prisma.quotaReminder.findMany({ where: { createdAt: { gte: new Date(Date.now() - 11 * 60_000) } } })).map((r) => r.apartmentId));
  const overdue: Awaited<ReturnType<typeof prisma.quota.findMany>> = [];
  let noResident: (typeof overdue)[number] | undefined;
  for (const q of await prisma.quota.findMany({ where: { status: { in: ["em_atraso", "pendente", "parcial"] } }, orderBy: [{ period: "asc" }, { apartmentId: "desc" }] })) {
    if (recent.has(q.apartmentId) || overdue.some((x) => x.apartmentId === q.apartmentId) || q.apartmentId === "apt_10_102") continue;
    const apt = await prisma.apartment.findUnique({ where: { id: q.apartmentId } });
    const hasResident = (apt?.residentId && (await prisma.resident.findFirst({ where: { id: apt.residentId, status: "activo" } }))) || (await prisma.resident.findFirst({ where: { apartmentId: q.apartmentId, status: "activo" } }));
    if (!hasResident) {
      noResident ??= q;
      continue;
    }
    overdue.push(q);
    if (overdue.length === 4) break;
  }
  // mesmo morador que o serviço usa: o da fracção (apartments.residentId) ou, na falta, o activo da fracção
  const setEmail = async (aptId: string, email: string | null) => {
    const apt = await prisma.apartment.findUnique({ where: { id: aptId } });
    const r = (apt?.residentId ? await prisma.resident.findFirst({ where: { id: apt.residentId, status: "activo" } }) : null) ?? (await prisma.resident.findFirst({ where: { apartmentId: aptId, status: "activo" } }));
    if (r) await prisma.resident.update({ where: { id: r.id }, data: { email: email ?? "" } });
    return r;
  };
  const [qa, qb, qc, qd] = overdue;
  await setEmail(qa.apartmentId, "morador.ficticio@exemplo.test");
  await setEmail(qb.apartmentId, "rejeita.ficticio@exemplo.test");
  await setEmail(qc.apartmentId, "temporario.ficticio@exemplo.test");
  await setEmail(qd.apartmentId, "");
  const k1 = key();
  const s1 = await fin.req("/api/reminders", { method: "POST", json: { quotaId: qa.id, clientKey: k1 } });
  ok("lembrete enviado (SMTP aceitou)", s1.status === 200 && s1.data.email === "enviado" && s1.data.portal === "entregue", JSON.stringify(s1.data));
  ok("destinatário mascarado na resposta", String(s1.data.recipient).startsWith("m***@"));
  ok("montante e fracção devolvidos", Number(s1.data.amount) > 0 && String(s1.data.apartment).startsWith("Bloco"));
  const dup = await fin.req("/api/reminders", { method: "POST", json: { quotaId: qa.id, clientKey: k1 } });
  ok("duplo clique (mesma chave) não duplica", dup.status === 200 && dup.data.repeated === true && dup.data.id === s1.data.id);
  ok("repetição imediata para a mesma quota recusada", (await fin.req("/api/reminders", { method: "POST", json: { quotaId: qa.id, clientKey: key() } })).status === 409);
  const s2 = await fin.req("/api/reminders", { method: "POST", json: { quotaId: qb.id, clientKey: key() } });
  ok("erro definitivo do SMTP: falhou", s2.status === 200 && s2.data.email === "falhou" && String(s2.data.error).includes("550"), JSON.stringify(s2.data));
  const s3 = await fin.req("/api/reminders", { method: "POST", json: { quotaId: qc.id, clientKey: key() } });
  ok("erro temporário: em fila para nova tentativa", s3.status === 200 && s3.data.email === "em_fila");
  const s4 = await fin.req("/api/reminders", { method: "POST", json: { quotaId: qd.id, clientKey: key() } });
  ok("sem contacto válido: indicado (notificação no portal mantém-se)", s4.status === 200 && s4.data.email === "sem_contacto");
  if (noResident) {
    const s5 = await fin.req("/api/reminders", { method: "POST", json: { quotaId: noResident.id, clientKey: key() } });
    ok("fracção sem morador activo: sem destinatário (indicado)", s5.status === 200 && s5.data.portal === "sem_morador" && s5.data.email === "sem_contacto");
  }
  ok("notificação do lembrete criada para o morador", !!(await prisma.notification.findUnique({ where: { id: `ntf_${s1.data.id}` } })));
  ok("Portaria e morador não enviam lembretes", (await por.req("/api/reminders", { method: "POST", json: { quotaId: qa.id, clientKey: key() } })).status === 403 && (await mor.req("/api/reminders", { method: "POST", json: { quotaId: qa.id, clientKey: key() } })).status === 403);
  const paidQ = await prisma.quota.findFirstOrThrow({ where: { status: "pago" } });
  ok("quota paga não recebe lembrete", (await fin.req("/api/reminders", { method: "POST", json: { quotaId: paidQ.id, clientKey: key() } })).status === 409);
  ok("SMTP falso recebeu apenas o envio aceite", received.some((l) => l.includes("morador.ficticio@exemplo.test")) && !received.some((l) => l.includes("rejeita")));

  // ————— 9. Emissão automática —————
  console.log("\n9 Emissão automática das quotas");
  const maxP = (await prisma.quota.findFirstOrThrow({ orderBy: { period: "desc" } })).period;
  const [y, q] = maxP.split("-T").map(Number);
  // trimestres seguintes ao último existente (a base de teste pode já ter trimestres futuros de demonstração)
  const add = (n: number) => {
    const t = (y * 4 + (q - 1) + n);
    return { year: Math.floor(t / 4), quarter: (t % 4) + 1 };
  };
  const start = (p: { year: number; quarter: number }) => `${p.year}-${String((p.quarter - 1) * 3 + 1).padStart(2, "0")}-01T00:05:00+01:00`;
  const n1q = add(1);
  const nowA = new Date(start(n1q));
  const periodA = `${n1q.year}-T${n1q.quarter}`;
  const activeApts = await prisma.apartment.count({ where: { active: true } });
  // concorrência: execução agendada x2 + emissão manual (botão) ao mesmo tempo
  const [ra, rb, manual] = await Promise.all([emitDueQuotas({ now: nowA, trigger: "cron" }), emitDueQuotas({ now: nowA, trigger: "interno" }), adm.action("emitQuotas", periodA)]);
  const countA = await prisma.quota.count({ where: { period: periodA } });
  ok("concorrência agendada + manual: uma quota por fracção", countA === activeApts && (await prisma.quota.groupBy({ by: ["apartmentId"], where: { period: periodA }, _count: true })).every((g) => g._count === 1), `${countA}/${activeApts} ${ra.status} ${rb.status} ${manual.status}`);
  const rep = await emitDueQuotas({ now: nowA, trigger: "cron" });
  ok("repetição: sem novas quotas", rep.status === "sem_alteracoes" && rep.created === 0);
  // recuperação após interrupção: serviço parado durante um trimestre inteiro
  const n3 = add(3);
  const rec = await emitDueQuotas({ now: new Date(start(n3)), trigger: "cron" });
  const pB = `${add(2).year}-T${add(2).quarter}`;
  const pC = `${n3.year}-T${n3.quarter}`;
  ok("recuperação: emite o trimestre em falta e o corrente", rec.status === "ok" && String(rec.periods) === `${pB},${pC}` && (await prisma.quota.count({ where: { period: pB } })) === activeApts && (await prisma.quota.count({ where: { period: pC } })) === activeApts, `${rec.periods}`);
  // viragem de ano em Luanda: 31/12 23:30 UTC = 01/01 00:30 em Luanda
  let k = 4;
  while (add(k).quarter !== 1) k++;
  const yr = add(k);
  const eve = new Date(`${yr.year - 1}-12-31T22:30:00Z`); // 23:30 em Luanda
  const beforeTurn = await emitDueQuotas({ now: eve, trigger: "cron" });
  ok("antes da meia-noite em Luanda ainda emite o 4.º trimestre", String(beforeTurn.periods).endsWith(`${yr.year - 1}-T4`) && (await prisma.quota.count({ where: { period: `${yr.year}-T1` } })) === 0);
  const turn = await emitDueQuotas({ now: new Date(`${yr.year - 1}-12-31T23:30:00Z`), trigger: "cron" });
  ok("viragem de ano (00:30 em Luanda): emite o 1.º trimestre do novo ano", String(turn.periods).includes(`${yr.year}-T1`) && (await prisma.quota.count({ where: { period: `${yr.year}-T1` } })) === activeApts);
  const runs = await prisma.scheduledRun.findMany({ where: { job: "emissao_quotas" }, orderBy: { id: "desc" }, take: 3 });
  ok("execuções registadas com resultado", runs.length === 3 && runs.every((r) => r.finishedAt && r.status !== "em_curso"));
  ok("estado da emissão disponível à gestão e recusado ao morador", (await fin.req("/api/quotas/emission")).status === 200 && (await mor.req("/api/quotas/emission")).status === 403 && (await mor.req("/api/quotas/emission", { method: "POST" })).status === 403);

  smtp.close();
  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  if (counts.fail) process.exit(1);
}
main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
