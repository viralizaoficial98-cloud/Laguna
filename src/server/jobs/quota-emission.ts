/**
 * EMISSÃO AUTOMÁTICA das quotas trimestrais (viragem de trimestre na hora de Luanda).
 *
 * - Reutiliza a acção `emitQuotas` do motor (a mesma do botão "Emitir quota"): mesmas fracções activas,
 *   valores por tipologia e data limite. O botão continua disponível como recuperação manual.
 * - Recuperação: emite o trimestre corrente e, se o serviço esteve parado na viragem, os trimestres em falta
 *   desde o último trimestre com quotas (no máximo MAX_CATCH_UP trimestres).
 * - Sem duplicados: a acção corre dentro da transacção com o trinco de escrita (SELECT … FOR UPDATE) e a base de
 *   dados garante quota única por fracção e trimestre (`quotas (apartmentId, period)`), mesmo com a execução
 *   agendada e a manual em simultâneo.
 * - Cada execução fica registada em `scheduled_runs` (início, fim, períodos, quotas criadas, estado, erro).
 * - Activação: cron do servidor (`npm run quotas:emit-due`) e/ou agendamento interno ao processo Node
 *   (src/instrumentation.ts, QUOTA_AUTO_EMISSION) — ver docs/FASE2-CORRECCOES.md.
 */
import type { Session } from "@/types";
import { prisma } from "../db";
import { runAction } from "../actions";
import { retryQueuedReminders } from "../mgmt/reminders";
import { currentQuarter, nextQuarter } from "@/lib/utils";

export const JOB = "emissao_quotas";
const MAX_CATCH_UP = 4;

/** Sessão técnica da execução agendada (registada na auditoria como "Sistema — emissão automática"). */
const SYSTEM: Session = { userId: "sistema", name: "Sistema — emissão automática", email: "", role: "administrador", title: "Execução agendada", startedAt: new Date(0).toISOString() };

/** Trimestres devidos até `now` (Luanda): os em falta desde o último com quotas e o corrente. */
export async function duePeriods(now = new Date()) {
  const cur = currentQuarter(now);
  const last = await prisma.quota.findFirst({ where: { period: { lte: cur } }, orderBy: { period: "desc" }, select: { period: true } });
  const out: string[] = [];
  if (last && last.period < cur) {
    for (let p = nextQuarter(last.period); p <= cur; p = nextQuarter(p)) out.push(p);
  } else out.push(cur);
  // o trimestre corrente entra sempre (completa fracções activadas entretanto); limite de recuperação
  if (!out.includes(cur)) out.push(cur);
  return { current: cur, periods: out.slice(-MAX_CATCH_UP), skipped: Math.max(0, out.length - MAX_CATCH_UP) };
}

export async function emitDueQuotas(opts: { now?: Date; trigger: "cron" | "interno" | "manual"; by?: Session } = { trigger: "cron" }) {
  const now = opts.now ?? new Date();
  const run = await prisma.scheduledRun.create({ data: { job: JOB, trigger: opts.trigger, status: "em_curso", startedAt: new Date() } });
  const result: { period: string; created: number }[] = [];
  try {
    const { periods, skipped } = await duePeriods(now);
    for (const period of periods) {
      const r = await runAction(opts.by ?? SYSTEM, "emitQuotas", [period]);
      result.push({ period, created: Number(r.value) || 0 });
    }
    const reminders = await retryQueuedReminders(now).catch(() => ({ processed: 0, sent: 0 }));
    const created = result.reduce((a, r) => a + r.created, 0);
    const message = [
      result.map((r) => `${r.period}: ${r.created} quota(s) emitida(s)`).join(" · "),
      skipped ? `${skipped} trimestre(s) anteriores não recuperados automaticamente (limite ${MAX_CATCH_UP}) — usar o botão Emitir quota.` : "",
      reminders.processed ? `lembretes em fila: ${reminders.sent}/${reminders.processed} enviados` : "",
    ]
      .filter(Boolean)
      .join(" · ");
    const done = await prisma.scheduledRun.update({ where: { id: run.id }, data: { status: created ? "ok" : "sem_alteracoes", created, periods: result.map((r) => r.period).join(",").slice(0, 255), message, finishedAt: new Date() } });
    return { ...done, results: result };
  } catch (e) {
    const message = (e instanceof Error ? e.message : String(e)).slice(0, 2000);
    console.error("[emissão automática] erro", message);
    return prisma.scheduledRun.update({ where: { id: run.id }, data: { status: "erro", message, periods: result.map((r) => r.period).join(",") || null, created: result.reduce((a, r) => a + r.created, 0), finishedAt: new Date() } });
  }
}

/** Execuções recentes e próximo trimestre (para a página Quotas trimestrais). */
export async function emissionStatus(now = new Date()) {
  const [runs, due] = await Promise.all([prisma.scheduledRun.findMany({ where: { job: JOB }, orderBy: { startedAt: "desc" }, take: 10 }), duePeriods(now)]);
  const emittedCurrent = (await prisma.quota.count({ where: { period: due.current } })) > 0;
  return {
    current: due.current,
    emittedCurrent,
    next: nextQuarter(due.current),
    automatic: process.env.QUOTA_AUTO_EMISSION !== "off",
    runs: runs.map((r) => ({ id: r.id, trigger: r.trigger, status: r.status, periods: r.periods, created: r.created, message: r.message, startedAt: r.startedAt.toISOString(), finishedAt: r.finishedAt?.toISOString() })),
  };
}
