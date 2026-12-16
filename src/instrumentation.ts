/**
 * Arranque do servidor Next.js (Node): agendamento interno da emissão automática das quotas trimestrais.
 * Verifica de hora a hora (e 1 minuto após o arranque) se há trimestre por emitir — recupera a viragem se o
 * serviço esteve parado. Desactivar com QUOTA_AUTO_EMISSION=off (por exemplo, se só usar o cron do servidor).
 * Pode coexistir com o cron: a emissão é idempotente e protegida na base de dados.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  if (process.env.QUOTA_AUTO_EMISSION === "off" || process.env.NODE_ENV !== "production") return;
  const g = globalThis as unknown as { __lagunaQuotaTimer?: NodeJS.Timeout };
  if (g.__lagunaQuotaTimer) return;
  const tick = async () => {
    try {
      const { emitDueQuotas } = await import("./server/jobs/quota-emission");
      await emitDueQuotas({ trigger: "interno" });
    } catch (e) {
      console.error("[emissão automática] falhou", e instanceof Error ? e.message : e);
    }
  };
  const minutes = Math.max(5, Number(process.env.QUOTA_AUTO_EMISSION_MINUTES ?? 60));
  setTimeout(() => void tick(), 60_000).unref();
  g.__lagunaQuotaTimer = setInterval(() => void tick(), minutes * 60_000);
  g.__lagunaQuotaTimer.unref();
}
