/**
 * Mapas de despesas gerados a partir dos MESMOS lançamentos (fonte única):
 *  - mapa mensal (linhas, totais das colunas monetárias, resumo por família e subfamília);
 *  - consolidado trimestral (três meses lado a lado, total por família);
 *  - duas visões: por COMPETÊNCIA (mês do mapa) e por DATA DE PAGAMENTO (caixa).
 *
 * Partilhado entre o cliente (páginas e impressão) e o servidor (exportações com permissões).
 * Os valores são somados em cêntimos inteiros (src/lib/money.ts). Despesas anuladas não contam.
 */
import type { Expense, ExpenseClass } from "@/types";
import { fromCents, netDifference, netOf, toCents } from "@/lib/money";

export type MapBasis = "competencia" | "pagamento";

export const MONTH_NAMES = ["Janeiro", "Fevereiro", "Março", "Abril", "Maio", "Junho", "Julho", "Agosto", "Setembro", "Outubro", "Novembro", "Dezembro"];

export const UNCLASSIFIED_ID = "__por_classificar";
export const COMPETENCE_RE = /^\d{4}-(0[1-9]|1[0-2])$/;

export const monthKey = (year: number, month: number) => `${year}-${String(month).padStart(2, "0")}`;
export const monthLabel = (key: string) => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;
export const quarterOfMonth = (month: number) => Math.floor((month - 1) / 3) + 1;
export const monthsOfQuarter = (year: number, quarter: number) => [1, 2, 3].map((i) => monthKey(year, (quarter - 1) * 3 + i));

/**
 * Competência de um lançamento. Os registos anteriores sem competência explícita usam a regra
 * já existente no portal (mês da data do registo, que define o trimestre) e ficam "por rever".
 */
export function competenceOf(e: Pick<Expense, "competence" | "date">): { month: string; review: boolean } {
  if (e.competence && COMPETENCE_RE.test(e.competence)) return { month: e.competence, review: false };
  return { month: e.date.slice(0, 7), review: true };
}

/** Líquido do lançamento (registado ou, na falta, calculado). */
export const netOfExpense = (e: Pick<Expense, "amount" | "vat" | "withholding" | "netAmount">) => e.netAmount ?? netOf(e.amount, e.vat ?? 0, e.withholding ?? 0);

/** Fornecedor habitual/ocasional (registos antigos: habitual quando têm fornecedor do cadastro). */
export const supplierKindOf = (e: Pick<Expense, "supplierKind" | "supplierId" | "supplierName">) => e.supplierKind ?? (e.supplierId ? "habitual" : e.supplierName ? "ocasional" : undefined);

/**
 * Pagamentos efectivos (visão de caixa): cada pagamento registado no seu mês.
 * Registos antigos sem estado são despesas pagas na data do registo (ou na data de pagamento, se existir).
 */
export function cashPayments(e: Expense): { date: string; amount: number }[] {
  if (e.status === "anulada") return [];
  if (e.payments?.length) return e.payments.map((p) => ({ date: p.date, amount: p.amount }));
  if (!e.status) return [{ date: e.paymentDate ?? e.date, amount: netOfExpense(e) }];
  if (e.status === "paga" && (e.paymentDate || e.date)) return [{ date: e.paymentDate ?? e.date, amount: e.paidAmount ?? netOfExpense(e) }];
  return [];
}

export interface MapRow {
  id: string;
  entity: string;
  supplierKind?: "habitual" | "ocasional";
  nif?: string;
  invoiceRef?: string;
  invoiceDate?: string;
  paymentDate?: string;
  description: string;
  amount: number;
  vat: number;
  withholding: number;
  net: number;
  /** pago no mês do mapa (visão de caixa) ou total pago (visão de competência) */
  paid: number;
  competence: string;
  competenceReview: boolean;
  familyId: string;
  familyName: string;
  subfamilyId: string;
  subfamilyName: string;
  unclassified: boolean;
  /** líquido registado − calculado (arredondamento a conferir) */
  netDiff: number;
  status: string;
  payrollSheetId?: string;
  /** o pagamento ocorreu noutro mês que não o da competência */
  paidInOtherMonth: boolean;
}

export interface Totals {
  count: number;
  amount: number;
  vat: number;
  withholding: number;
  net: number;
  paid: number;
}

export interface FamilySummary extends Totals {
  id: string;
  name: string;
  subfamilies: (Totals & { id: string; name: string })[];
}

export interface MonthlyMap {
  month: string;
  basis: MapBasis;
  rows: MapRow[];
  totals: Totals;
  families: FamilySummary[];
  pendingClassification: number;
  pendingCompetence: number;
  netDiffCount: number;
}

const zero = (): { count: number; amount: number; vat: number; withholding: number; net: number; paid: number } => ({ count: 0, amount: 0, vat: 0, withholding: 0, net: 0, paid: 0 });

/** Acumulador em cêntimos. */
function add(acc: Totals, r: Pick<MapRow, "amount" | "vat" | "withholding" | "net" | "paid">) {
  acc.count += 1;
  acc.amount += toCents(r.amount);
  acc.vat += toCents(r.vat);
  acc.withholding += toCents(r.withholding);
  acc.net += toCents(r.net);
  acc.paid += toCents(r.paid);
}
const fin = <T extends Totals>(t: T): T => ({ ...t, amount: fromCents(t.amount), vat: fromCents(t.vat), withholding: fromCents(t.withholding), net: fromCents(t.net), paid: fromCents(t.paid) });

function classLookup(classes: ExpenseClass[]) {
  const byId = new Map(classes.map((c) => [c.id, c]));
  const order = (id: string) => byId.get(id)?.position ?? 9999;
  return { byId, order };
}

export function toRow(e: Expense, classes: ReturnType<typeof classLookup>, month: string, basis: MapBasis): MapRow {
  const comp = competenceOf(e);
  const fam = e.familyId ? classes.byId.get(e.familyId) : undefined;
  const sub = e.subfamilyId ? classes.byId.get(e.subfamilyId) : undefined;
  const cash = cashPayments(e);
  const paidAll = fromCents(cash.reduce((a, p) => a + toCents(p.amount), 0));
  const paidHere = fromCents(cash.filter((p) => p.date.slice(0, 7) === month).reduce((a, p) => a + toCents(p.amount), 0));
  const paidMonths = new Set(cash.map((p) => p.date.slice(0, 7)));
  return {
    id: e.id,
    entity: e.supplierName ?? "—",
    supplierKind: supplierKindOf(e),
    nif: e.nif,
    invoiceRef: e.invoiceRef,
    invoiceDate: e.invoiceDate,
    paymentDate: e.paymentDate ?? (cash.length ? cash[cash.length - 1].date : undefined),
    description: e.description,
    amount: e.amount,
    vat: e.vat ?? 0,
    withholding: e.withholding ?? 0,
    net: netOfExpense(e),
    paid: basis === "pagamento" ? paidHere : paidAll,
    competence: comp.month,
    competenceReview: comp.review,
    familyId: fam ? fam.id : UNCLASSIFIED_ID,
    familyName: fam ? fam.name : "Por classificar",
    subfamilyId: fam ? (sub?.id ?? `${fam.id}__sem`) : `${UNCLASSIFIED_ID}__${e.category}`,
    subfamilyName: fam ? (sub?.name ?? "Sem subfamília") : `Categoria anterior: ${e.category}`,
    unclassified: !fam,
    netDiff: netDifference(e),
    status: e.status ?? "legado",
    payrollSheetId: e.payrollSheetId,
    paidInOtherMonth: [...paidMonths].some((m) => m !== comp.month),
  };
}

/** Lançamentos que pertencem a um mês na visão indicada. */
export function inMonth(e: Expense, month: string, basis: MapBasis) {
  if (e.status === "anulada") return false;
  if (basis === "competencia") return competenceOf(e).month === month;
  return cashPayments(e).some((p) => p.date.slice(0, 7) === month);
}

function summarize(rows: MapRow[], classes: ReturnType<typeof classLookup>): FamilySummary[] {
  const fams = new Map<string, FamilySummary & { _subs: Map<string, Totals & { id: string; name: string }> }>();
  for (const r of rows) {
    let f = fams.get(r.familyId);
    if (!f) {
      f = { id: r.familyId, name: r.familyName, ...zero(), subfamilies: [], _subs: new Map() };
      fams.set(r.familyId, f);
    }
    add(f, r);
    let s = f._subs.get(r.subfamilyId);
    if (!s) {
      s = { id: r.subfamilyId, name: r.subfamilyName, ...zero() };
      f._subs.set(r.subfamilyId, s);
    }
    add(s, r);
  }
  return [...fams.values()]
    .sort((a, b) => (a.id === UNCLASSIFIED_ID ? 1 : b.id === UNCLASSIFIED_ID ? -1 : classes.order(a.id) - classes.order(b.id)))
    .map(({ _subs, ...f }) => ({ ...fin(f), subfamilies: [..._subs.values()].sort((a, b) => classes.order(a.id) - classes.order(b.id)).map(fin) }));
}

/** Mapa mensal (ano + mês, visão por competência ou por data de pagamento). */
export function monthlyMap(expenses: Expense[], classes: ExpenseClass[], month: string, basis: MapBasis = "competencia"): MonthlyMap {
  const lk = classLookup(classes);
  const rows = expenses
    .filter((e) => inMonth(e, month, basis))
    .map((e) => toRow(e, lk, month, basis))
    .sort((a, b) => (a.paymentDate ?? a.invoiceDate ?? "").localeCompare(b.paymentDate ?? b.invoiceDate ?? "") || a.entity.localeCompare(b.entity));
  const totals = zero();
  rows.forEach((r) => add(totals, r));
  return {
    month,
    basis,
    rows,
    totals: fin(totals),
    families: summarize(rows, lk),
    pendingClassification: rows.filter((r) => r.unclassified).length,
    pendingCompetence: rows.filter((r) => r.competenceReview).length,
    netDiffCount: rows.filter((r) => r.netDiff !== 0).length,
  };
}

export interface QuarterMap {
  year: number;
  quarter: number;
  basis: MapBasis;
  months: MonthlyMap[];
  families: { id: string; name: string; byMonth: Totals[]; total: Totals }[];
  byMonth: Totals[];
  /** totais calculados directamente sobre o trimestre (para conferir com a soma dos meses) */
  total: Totals;
  /** a soma dos três meses é igual ao total do trimestre em todas as colunas */
  consistent: boolean;
  /** meses do trimestre sem lançamentos */
  emptyMonths: string[];
}

/** Consolidado trimestral: os três meses lado a lado, com a mesma regra do mapa mensal. */
export function quarterMap(expenses: Expense[], classes: ExpenseClass[], year: number, quarter: number, basis: MapBasis = "competencia"): QuarterMap {
  const lk = classLookup(classes);
  const keys = monthsOfQuarter(year, quarter);
  const months = keys.map((m) => monthlyMap(expenses, classes, m, basis));
  // total do trimestre calculado de forma independente (lançamentos cujo mês pertence ao trimestre)
  const direct = zero();
  for (const m of keys) for (const e of expenses) if (inMonth(e, m, basis)) add(direct, toRow(e, lk, m, basis));
  const total = fin(direct);
  const ids = new Map<string, string>();
  months.forEach((m) => m.families.forEach((f) => ids.set(f.id, f.name)));
  const families = [...ids.entries()]
    .sort(([a], [b]) => (a === UNCLASSIFIED_ID ? 1 : b === UNCLASSIFIED_ID ? -1 : lk.order(a) - lk.order(b)))
    .map(([id, name]) => {
      const byMonth = months.map((m) => {
        const f = m.families.find((x) => x.id === id);
        return f ? { count: f.count, amount: f.amount, vat: f.vat, withholding: f.withholding, net: f.net, paid: f.paid } : { ...zero() };
      });
      const t = zero();
      byMonth.forEach((b) => {
        t.count += b.count;
        t.amount += toCents(b.amount);
        t.vat += toCents(b.vat);
        t.withholding += toCents(b.withholding);
        t.net += toCents(b.net);
        t.paid += toCents(b.paid);
      });
      return { id, name, byMonth, total: fin(t) };
    });
  const byMonth = months.map((m) => m.totals);
  const sumKey = (k: keyof Totals) => byMonth.reduce((a, t) => a + (k === "count" ? t.count : toCents(t[k])), 0);
  const consistent = (["amount", "vat", "withholding", "net", "paid"] as const).every((k) => sumKey(k) === toCents(total[k])) && sumKey("count") === total.count;
  return { year, quarter, basis, months, families, byMonth, total, consistent, emptyMonths: months.filter((m) => m.rows.length === 0).map((m) => m.month) };
}

/** Totais por família para um conjunto arbitrário de lançamentos (dashboard). */
export function familyTotals(expenses: Expense[], classes: ExpenseClass[]) {
  const lk = classLookup(classes);
  const rows = expenses.filter((e) => e.status !== "anulada").map((e) => toRow(e, lk, competenceOf(e).month, "competencia"));
  return summarize(rows, lk);
}

/** Linhas para exportação (CSV/Excel) do mapa mensal — mesma ordem de colunas do mapa em papel. */
export const MAP_HEAD = ["N.º", "Entidade", "Tipo de fornecedor", "NIF", "Ref. factura", "Data da factura", "Data do pagamento", "Descrição", "Família", "Subfamília", "Competência", "Valor (Kz)", "IVA (Kz)", "Retenção (Kz)", "Líquido (Kz)", "Pago (Kz)", "Observações"];
export function mapExportRows(m: MonthlyMap): (string | number)[][] {
  return m.rows.map((r, i) => [
    String(i + 1),
    r.entity,
    r.supplierKind === "ocasional" ? "Outros fornecedores" : r.supplierKind === "habitual" ? "Habitual" : "",
    r.nif ?? "",
    r.invoiceRef ?? "",
    r.invoiceDate ?? "",
    r.paymentDate ?? "",
    r.description,
    r.familyName,
    r.subfamilyName,
    r.competence,
    r.amount,
    r.vat,
    r.withholding,
    r.net,
    r.paid,
    [r.unclassified ? "por classificar" : "", r.competenceReview ? "competência por rever" : "", r.netDiff ? `líquido ≠ cálculo (${r.netDiff.toFixed(2)})` : "", r.paidInOtherMonth ? "pago noutro mês" : ""].filter(Boolean).join("; "),
  ]);
}

/** CSV (separador ";" e vírgula decimal, como o Excel em português). */
export function toCsv(head: string[], rows: (string | number)[][]) {
  const cell = (v: string | number) => {
    const s = typeof v === "number" ? v.toFixed(2).replace(".", ",") : String(v ?? "");
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return "﻿" + [head, ...rows].map((r) => r.map(cell).join(";")).join("\r\n");
}
