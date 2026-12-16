/**
 * Emissão automática das quotas trimestrais — para o agendamento (cron) do servidor.
 *
 *   npm run quotas:emit-due                       # trimestre corrente em Luanda (+ recuperação)
 *   npm run quotas:emit-due -- --now=2027-01-01T00:05:00+01:00   # ensaio de uma data (base de TESTE)
 *
 * Idempotente: pode ser executado várias vezes (ex.: de hora a hora) sem duplicar quotas.
 */
import "dotenv/config";
import { prisma } from "@/server/db";
import { emitDueQuotas } from "@/server/jobs/quota-emission";

async function main() {
  const arg = process.argv.find((a) => a.startsWith("--now="));
  if (arg && process.env.NODE_ENV === "production") throw new Error("--now só pode ser usado em ensaio.");
  const now = arg ? new Date(arg.slice(6)) : new Date();
  if (Number.isNaN(now.getTime())) throw new Error("Data inválida em --now.");
  const r = await emitDueQuotas({ now, trigger: "cron" });
  console.log(JSON.stringify({ status: r.status, periods: r.periods, created: r.created, message: r.message }));
  await prisma.$disconnect();
  if (r.status === "erro") process.exit(1);
}
main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
