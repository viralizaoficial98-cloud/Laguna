/**
 * Indicadores de DESPESA dos dashboards — fonte única (Dashboard Operacional, Executivo, Resumo/Dashboard
 * Financeiro, relatórios). Usa os mesmos lançamentos e a mesma regra de competência dos mapas
 * (src/domain/expense-maps.ts), para que os totais reconciliem com o mapa mensal e o consolidado trimestral.
 *
 * Regras (auditadas — ver docs/FASE2-CORRECCOES.md):
 *  - origem: apenas os lançamentos de Despesas (`expenses`); custos registados nas tarefas de Manutenção
 *    (Operações) não são despesas lançadas e são mostrados à parte, para não contarem duas vezes;
 *  - montante: LÍQUIDO (valor + IVA − retenção, ou o líquido apurado registado) — o que sai da conta;
 *  - período: COMPETÊNCIA (mês do mapa; registos antigos sem competência usam o mês da data do registo);
 *  - estados: anuladas excluídas; pendentes, aprovadas e parciais contam no total e em "por pagar";
 *  - "pago": valor efectivamente pago das despesas do período (registos antigos sem estado = pagos);
 *  - caixa: pagamentos pela DATA DE PAGAMENTO (visão diferente, identificada como tal);
 *  - manutenção = categorias Manutenção e Elevadores (a família define a categoria); operacionais = restantes;
 *  - despesas por classificar entram no total, na categoria anterior.
 */
import type { Expense } from "@/types";
import { cashPayments, competenceOf, netOfExpense } from "./expense-maps";
import { fromCents, toCents } from "@/lib/money";

export const MAINTENANCE_CATEGORIES: Expense["category"][] = ["Manutenção", "Elevadores"];

export interface ExpenseScope {
  year?: number;
  quarter?: number;
  /** "AAAA-MM" — sobrepõe ano/trimestre */
  month?: string;
}

/** O mês "AAAA-MM" pertence ao âmbito? */
export function monthInScope(month: string, s: ExpenseScope) {
  if (s.month) return month === s.month;
  const y = Number(month.slice(0, 4));
  const q = Math.floor((Number(month.slice(5, 7)) - 1) / 3) + 1;
  return (!s.year || y === s.year) && (!s.quarter || q === s.quarter);
}

/** Valor pago de uma despesa (registos antigos sem estado são despesas pagas). */
export const paidOf = (e: Expense) => (e.status === "anulada" ? 0 : !e.status ? netOfExpense(e) : (e.paidAmount ?? 0));

export interface ExpenseIndicators {
  count: number;
  total: number;
  maintenance: number;
  operational: number;
  paid: number;
  due: number;
  dueCount: number;
  voidedCount: number;
  unclassifiedCount: number;
  unclassifiedTotal: number;
  /** pagamentos efectuados no âmbito, pela data de pagamento (caixa) */
  cashPaid: number;
  byCategory: { key: string; label: string; value: number }[];
}

export function expenseIndicators(expenses: Expense[], scope: ExpenseScope): ExpenseIndicators {
  const scoped = expenses.filter((e) => monthInScope(competenceOf(e).month, scope));
  const valid = scoped.filter((e) => e.status !== "anulada");
  const c = (f: (e: Expense) => number, list = valid) => list.reduce((a, e) => a + toCents(f(e)), 0);
  const total = c(netOfExpense);
  const maint = c(netOfExpense, valid.filter((e) => MAINTENANCE_CATEGORIES.includes(e.category)));
  const paid = c(paidOf);
  const dueList = valid.filter((e) => e.status === "pendente" || e.status === "aprovada" || e.status === "parcialmente_paga");
  const due = dueList.reduce((a, e) => a + toCents(netOfExpense(e)) - toCents(e.paidAmount ?? 0), 0);
  const unclassified = valid.filter((e) => !e.familyId);
  const cash = expenses.reduce((a, e) => a + cashPayments(e).filter((p) => monthInScope(p.date.slice(0, 7), scope)).reduce((x, p) => x + toCents(p.amount), 0), 0);
  const cats = new Map<string, number>();
  valid.forEach((e) => cats.set(e.category, (cats.get(e.category) ?? 0) + toCents(netOfExpense(e))));
  return {
    count: valid.length,
    total: fromCents(total),
    maintenance: fromCents(maint),
    operational: fromCents(total - maint),
    paid: fromCents(paid),
    due: fromCents(due),
    dueCount: dueList.length,
    voidedCount: scoped.length - valid.length,
    unclassifiedCount: unclassified.length,
    unclassifiedTotal: fromCents(c(netOfExpense, unclassified)),
    cashPaid: fromCents(cash),
    byCategory: [...cats.entries()].map(([k, v]) => ({ key: k, label: k, value: fromCents(v) })).filter((x) => x.value > 0),
  };
}
