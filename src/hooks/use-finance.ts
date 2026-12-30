"use client";

import { useMemo } from "react";
import { useDemoStore } from "@/store/demo-store";
import { currentQuarter, formatQuarter, parseQuarter, quarterOf, todayISO } from "@/lib/utils";
import { TYPOLOGIES } from "@/data/management";
import { useBlockCodes } from "@/hooks/use-blocks";
import { expenseIndicators } from "@/domain/finance-indicators";
import { sumKz } from "@/lib/money";
import type { Quota, TypologyCode } from "@/types";

/** Trimestre corrente em Luanda (ex.: "2026-T4") no carregamento do módulo — use `currentQuarter()` para o valor actual. */
export const CURRENT_PERIOD = currentQuarter();

export interface FinanceFilter {
  year?: number;
  quarter?: number;
  block?: string;
  typology?: TypologyCode;
}

function inPeriod(period: string, f: FinanceFilter) {
  const { year, quarter } = parseQuarter(period);
  return (!f.year || year === f.year) && (!f.quarter || quarter === f.quarter);
}

/**
 * Indicadores financeiros TRIMESTRAIS derivados do estado (quotas, pagamentos validados,
 * reservas e despesas lançadas). Fonte única para todos os dashboards.
 * Despesas: ver src/domain/finance-indicators.ts (líquido, por competência, anuladas excluídas).
 * - prevista: quotas emitidas · cobrada: valores validados (inclui parciais)
 * - por cobrar (pendente): remanescente no prazo · dívida vencida: remanescente após a data limite
 */
export function useFinance(filter: FinanceFilter = {}) {
  const blockCodes = useBlockCodes();
  const quotas = useDemoStore((s) => s.quotas);
  const payments = useDemoStore((s) => s.payments);
  const apartments = useDemoStore((s) => s.apartments);
  const fixedExpenses = useDemoStore((s) => s.expenses);
  const opsTasks = useDemoStore((s) => s.opsTasks);
  const reservations = useDemoStore((s) => s.reservations);
  const { year, quarter, block, typology } = filter;

  return useMemo(() => {
    const f = { year, quarter, block };
    const today = todayISO();
    const nowPeriod = currentQuarter();
    const aptOf = new Map(apartments.map((a) => [a.id, a]));
    const matchApt = (id: string) => (!block || aptOf.get(id)?.block === block) && (!typology || aptOf.get(id)?.typology === typology);
    // na projecção agregada (Gestor Financeiro) a quota traz o bloco e a tipologia, sem identificar a fracção
    const blockOfQuota = (q: Quota) => q.block ?? aptOf.get(q.apartmentId)?.block;
    const matchQuota = (q: Quota) => (q.block === undefined ? matchApt(q.apartmentId) : (!block || q.block === block) && (!typology || q.typology === typology));
    const remaining = (q: Quota) => Math.max(0, q.amount - q.paidAmount);
    const sum = (list: Quota[]) => list.reduce((a, q) => a + q.amount, 0);
    const paidSum = (list: Quota[]) => list.reduce((a, q) => a + q.paidAmount, 0);
    const remSum = (list: Quota[]) => list.reduce((a, q) => a + remaining(q), 0);
    const isOverdue = (q: Quota) => remaining(q) > 0 && q.dueDate < today && q.status !== "em_analise";
    const isPending = (q: Quota) => remaining(q) > 0 && q.dueDate >= today && q.status !== "em_analise";

    const scoped = quotas.filter((q) => inPeriod(q.period, f) && matchQuota(q));
    const byStatus = (st: Quota["status"], list = scoped) => list.filter((q) => q.status === st);

    // despesas = lançamentos de Despesas (fonte única, igual aos mapas). Os custos registados nas tarefas de
    // manutenção (Operações) NÃO são somados: não são lançamentos de despesa e duplicariam a factura quando
    // esta for lançada; são apresentados à parte como "custos de operações por lançar".
    // despesas e reservas são do condomínio: não se filtram por bloco/tipologia
    const exp = expenseIndicators(fixedExpenses, { year, quarter });
    const expensesTotal = exp.total;
    const maintenanceTotal = exp.maintenance;
    const opsCosts = opsTasks.filter((t) => t.area === "manutencao" && t.status === "concluida" && t.actualCost && t.executedDate && inPeriod(quarterOf(t.executedDate), f));
    const opsMaintenanceCosts = sumKz(opsCosts.map((t) => t.actualCost!));

    const confirmedRes = reservations.filter((r) => r.status === "confirmada");
    const resPeriod = (r: (typeof reservations)[number]) => quarterOf((r.payment?.reviewedAt ?? r.date).slice(0, 10));
    const reservationRevenue = confirmedRes.filter((r) => inPeriod(resPeriod(r), f) && matchApt(r.apartmentId)).reduce((a, r) => a + r.fee, 0);

    const periods = Array.from(new Set([...quotas.map((q) => q.period), ...fixedExpenses.map((e) => e.period)]))
      .filter((p) => (!year || parseQuarter(p).year === year) && p <= nowPeriod)
      .sort();

    const base = periods.map((period) => {
      const list = quotas.filter((q) => q.period === period && matchQuota(q));
      const pq = parseQuarter(period);
      const pe = expenseIndicators(fixedExpenses, { year: pq.year, quarter: pq.quarter });
      const reservas = confirmedRes.filter((r) => resPeriod(r) === period && matchApt(r.apartmentId)).reduce((a, r) => a + r.fee, 0);
      const prevista = sum(list);
      const recebida = paidSum(list);
      return {
        period,
        label: formatQuarter(period, "short"),
        prevista,
        recebida,
        emitido: prevista,
        recebido: recebida,
        emAtraso: remSum(list.filter(isOverdue)),
        reservas,
        despesas: pe.total,
        despesasPagas: pe.paid,
        resultado: recebida + reservas - pe.paid,
        taxa: prevista ? Math.round((recebida / prevista) * 1000) / 10 : 0,
      };
    });
    // saldo acumulado (recebido + reservas − despesas)
    const quarterly = base.reduce<((typeof base)[number] & { saldo: number })[]>((acc, q) => [...acc, { ...q, saldo: (acc.at(-1)?.saldo ?? 0) + q.resultado }], []);

    const expensesByCategory = exp.byCategory;

    const byBlock = blockCodes.map((b) => {
      const list = scoped.filter((q) => blockOfQuota(q) === b);
      const paid = list.filter((q) => q.status === "pago").length;
      return {
        block: b,
        label: b,
        divida: remSum(list.filter(isOverdue)),
        porCobrar: remSum(list.filter(isPending)),
        prevista: sum(list),
        recebida: paidSum(list),
        taxa: sum(list) ? Math.round((paidSum(list) / sum(list)) * 1000) / 10 : 0,
        total: list.length,
        pagas: paid,
      };
    });

    const byTypology = TYPOLOGIES.map((t) => {
      const list = scoped.filter((q) => q.typology === t);
      return { key: t, label: t, prevista: sum(list), recebida: paidSum(list), divida: remSum(list.filter(isOverdue)), quotas: list.length };
    });

    const expected = sum(scoped);
    const received = paidSum(scoped);
    const overdue = remSum(scoped.filter(isOverdue));
    const pending = remSum(scoped.filter(isPending));
    const analysisQuotas = byStatus("em_analise");

    const scopedIds = new Set(scoped.map((q) => q.id));
    const scopedPayments = payments.filter((p) => scopedIds.has(p.quotaId));
    const approved = scopedPayments.filter((p) => p.status === "aprovado");
    const rejected = scopedPayments.filter((p) => p.status === "rejeitado");
    const inValidation = scopedPayments.filter((p) => p.status === "em_analise");

    const arrearsApts = new Set(scoped.filter(isOverdue).map((q) => q.apartmentId));

    const statusCounts = (["pago", "parcial", "em_analise", "pendente", "em_atraso"] as const).map((s) => ({ status: s, count: byStatus(s).length, amount: s === "pago" ? paidSum(byStatus(s)) : s === "parcial" ? remSum(byStatus(s)) : sum(byStatus(s)) }));
    const current = quarterly.find((m) => m.period === nowPeriod);

    return {
      expected,
      received,
      receivedPayments: approved.reduce((a, p) => a + (p.validatedAmount ?? p.amount), 0),
      /** por cobrar (no prazo) + dívida vencida */
      debt: overdue + pending,
      /** líquido das despesas lançadas com competência no período (todas excepto anuladas) */
      expensesTotal,
      maintenanceTotal,
      operationalExpenses: exp.operational,
      /** pago das despesas do período · por pagar · pagamentos pela data de pagamento (caixa) */
      expensesPaid: exp.paid,
      expensesDue: exp.due,
      expensesDueCount: exp.dueCount,
      expensesCashPaid: exp.cashPaid,
      expensesCount: exp.count,
      expensesVoidedCount: exp.voidedCount,
      expensesUnclassified: exp.unclassifiedTotal,
      expensesUnclassifiedCount: exp.unclassifiedCount,
      /** custos registados em tarefas de manutenção concluídas (Operações) — informativos, fora dos totais */
      opsMaintenanceCosts,
      opsMaintenanceCount: opsCosts.length,
      reservationRevenue,
      /** saldo do período = cobrado (quotas) + reservas confirmadas − despesas efectivamente pagas */
      result: received + reservationRevenue - exp.paid,
      collectionRate: expected ? received / expected : 0,
      pending,
      pendingCount: scoped.filter(isPending).length,
      overdue,
      overdueCount: scoped.filter(isOverdue).length,
      partialCount: byStatus("parcial").length,
      analysis: inValidation.reduce((a, p) => a + p.amount, 0),
      analysisCount: analysisQuotas.length,
      approvedCount: approved.length,
      rejectedCount: rejected.length,
      paidCount: byStatus("pago").length,
      arrearsCount: arrearsApts.size,
      quarterly,
      expensesByCategory,
      byBlock,
      byTypology,
      statusCounts,
      quarterRevenue: current?.recebida ?? 0,
      quarterExpected: current?.prevista ?? 0,
      years: Array.from(new Set(quotas.map((q) => q.year))).sort(),
    };
  }, [quotas, payments, apartments, fixedExpenses, opsTasks, reservations, year, quarter, block, typology, blockCodes]);
}
