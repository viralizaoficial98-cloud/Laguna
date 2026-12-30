/**
 * Indicadores financeiros TRIMESTRAIS (quotas, pagamentos, reservas e despesas) — fonte única dos dashboards,
 * das Receitas e dos Relatórios.
 *
 * Os cálculos correm sobre LINHAS AGREGÁVEIS (montantes em cêntimos, com contagem):
 *  - perfis com acesso aos módulos Quotas/Pagamentos: uma linha por quota e por pagamento (calculadas no cliente
 *    a partir do estado);
 *  - perfis sem esses módulos (Gestor Financeiro): o SERVIDOR agrupa as quotas e os pagamentos
 *    (`financeAggregates`) e envia apenas os grupos necessários aos filtros (ano, trimestre, bloco, tipologia),
 *    sem fracção, morador, referência, comprovativo nem recibo — nenhuma linha individual sai do servidor.
 * As duas vias usam a mesma função (`computeFinance`), por isso os totais coincidem (ver tests/unit.test.ts).
 */
import type { Apartment, Expense, OpsTask, Payment, PaymentMethod, PaymentStatus, Quota, QuotaStatus, Reservation, TypologyCode } from "@/types";
import { TYPOLOGIES } from "@/data/management";
import { formatQuarter, parseQuarter, quarterOf } from "@/lib/utils";
import { fromCents, toCents } from "@/lib/money";
import { expenseIndicators } from "./finance-indicators";

export interface FinanceFilter {
  year?: number;
  quarter?: number;
  block?: string;
  typology?: TypologyCode;
}

/** Grupo de quotas (mesmos período, bloco, tipologias, estado, data limite e liquidação). Montantes em cêntimos. */
export interface QuotaGroup {
  period: string;
  year: number;
  block: string;
  /** tipologia da fracção (filtro) */
  aptTypology: string;
  /** tipologia usada no cálculo da quota (gráfico por tipologia) */
  typology: TypologyCode;
  status: QuotaStatus;
  /** prazo na data de referência: data limite já passada ("vencida") ou não ("no_prazo") */
  due: "vencida" | "no_prazo";
  /** remanescente nulo (sem valor por cobrar) */
  settled: boolean;
  count: number;
  amountCents: number;
  paidCents: number;
  remainingCents: number;
}

/** Grupo de pagamentos (âmbito da quota, estado, método e ano do pagamento). Montantes em cêntimos. */
export interface PaymentGroup {
  /** período da quota ("" se a quota já não existir) */
  period: string;
  block: string;
  aptTypology: string;
  status: PaymentStatus;
  method: PaymentMethod;
  paidYear: number;
  count: number;
  amountCents: number;
  /** valor validado (ou submetido, se não houver valor validado) */
  validatedCents: number;
}

export interface FinanceAggregates {
  /** data (Luanda) de referência da classificação vencida / no prazo e da contagem de fracções com dívida */
  asOf: string;
  quotaGroups: QuotaGroup[];
  paymentGroups: PaymentGroup[];
  /** n.º de fracções com quotas vencidas por âmbito: chave `ano|trimestre|bloco|tipologia` ("" = todos) */
  arrears: Record<string, number>;
}

const remainingCents = (q: Pick<Quota, "amount" | "paidAmount">) => Math.max(0, toCents(q.amount) - toCents(q.paidAmount));
export const arrearsKey = (f: FinanceFilter) => `${f.year ?? ""}|${f.quarter ?? ""}|${f.block ?? ""}|${f.typology ?? ""}`;

function inPeriod(period: string, f: { year?: number; quarter?: number }) {
  if (!period) return false;
  const { year, quarter } = parseQuarter(period);
  return (!f.year || year === f.year) && (!f.quarter || quarter === f.quarter);
}

/** Uma linha por quota (n = 1), com o bloco e a tipologia da fracção. */
export function quotaRows(quotas: Quota[], apartments: Pick<Apartment, "id" | "block" | "typology">[], today: string): (QuotaGroup & { aptId: string })[] {
  const aptOf = new Map(apartments.map((a) => [a.id, a]));
  return quotas.map((q) => {
    const rem = remainingCents(q);
    return {
      aptId: q.apartmentId,
      period: q.period,
      year: q.year,
      block: aptOf.get(q.apartmentId)?.block ?? "",
      aptTypology: aptOf.get(q.apartmentId)?.typology ?? "",
      typology: q.typology,
      status: q.status,
      due: q.dueDate < today ? "vencida" : "no_prazo",
      settled: rem === 0,
      count: 1,
      amountCents: toCents(q.amount),
      paidCents: toCents(q.paidAmount),
      remainingCents: rem,
    };
  });
}

/** Uma linha por pagamento, no âmbito (período, bloco, tipologia) da quota a que respeita. */
export function paymentRows(payments: Payment[], quotas: Quota[], apartments: Pick<Apartment, "id" | "block" | "typology">[]): PaymentGroup[] {
  const quotaOf = new Map(quotas.map((q) => [q.id, q]));
  const aptOf = new Map(apartments.map((a) => [a.id, a]));
  return payments.map((p) => {
    const q = quotaOf.get(p.quotaId);
    const apt = q ? aptOf.get(q.apartmentId) : undefined;
    return {
      period: q?.period ?? "",
      block: apt?.block ?? "",
      aptTypology: apt?.typology ?? "",
      status: p.status,
      method: p.method,
      paidYear: Number(String(p.paidAt).slice(0, 4)),
      count: 1,
      amountCents: toCents(p.amount),
      validatedCents: toCents(p.validatedAmount ?? p.amount),
    };
  });
}

const isOverdue = (q: QuotaGroup) => !q.settled && q.due === "vencida" && q.status !== "em_analise";
const isPending = (q: QuotaGroup) => !q.settled && q.due === "no_prazo" && q.status !== "em_analise";

/**
 * Agregação no SERVIDOR para perfis sem os módulos Quotas/Pagamentos: só grupos (nenhuma linha individual).
 * `blockCodes` e os anos definem os âmbitos pré-calculados da contagem de fracções com dívida.
 */
export function financeAggregates(d: { quotas: Quota[]; payments: Payment[]; apartments: Pick<Apartment, "id" | "block" | "typology">[] }, today: string, blockCodes: string[]): FinanceAggregates {
  const qRows = quotaRows(d.quotas, d.apartments, today);
  const group = <T extends { count: number }>(rows: T[], keyOf: (r: T) => string, sum: (a: T, b: T) => void) => {
    const m = new Map<string, T>();
    for (const r of rows) {
      const k = keyOf(r);
      const cur = m.get(k);
      if (cur) sum(cur, r);
      else m.set(k, { ...r });
    }
    return [...m.values()];
  };
  const quotaGroups = group(
    qRows,
    (r) => [r.period, r.block, r.aptTypology, r.typology, r.status, r.due, r.settled].join("|"),
    (a, b) => {
      a.count += b.count;
      a.amountCents += b.amountCents;
      a.paidCents += b.paidCents;
      a.remainingCents += b.remainingCents;
    },
  ).map((g) => {
    const { aptId: _drop, ...rest } = g;
    void _drop;
    return rest;
  });
  const paymentGroups = group(
    paymentRows(d.payments, d.quotas, d.apartments),
    (r) => [r.period, r.block, r.aptTypology, r.status, r.method, r.paidYear].join("|"),
    (a, b) => {
      a.count += b.count;
      a.amountCents += b.amountCents;
      a.validatedCents += b.validatedCents;
    },
  );
  // fracções distintas com quotas vencidas, por âmbito de filtro (não se obtém somando grupos)
  const arrears: Record<string, number> = {};
  const overdue = qRows.filter((r) => isOverdue(r));
  const years = [undefined, ...new Set(qRows.map((r) => r.year))];
  for (const year of years)
    for (const quarter of [undefined, 1, 2, 3, 4])
      for (const block of [undefined, ...blockCodes])
        for (const typology of [undefined, ...TYPOLOGIES]) {
          const f = { year, quarter, block, typology };
          const n = new Set(overdue.filter((r) => inPeriod(r.period, f) && (!block || r.block === block) && (!typology || r.aptTypology === typology)).map((r) => r.aptId)).size;
          if (n) arrears[arrearsKey(f)] = n;
        }
  return { asOf: today, quotaGroups, paymentGroups, arrears };
}

export interface FinanceInput {
  quotaRows: (QuotaGroup & { aptId?: string })[];
  paymentRows: PaymentGroup[];
  /** contagem pré-calculada (agregados do servidor); sem ela conta as fracções distintas das linhas */
  arrears?: Record<string, number>;
  apartments: Pick<Apartment, "id" | "block" | "typology">[];
  expenses: Expense[];
  opsTasks: OpsTask[];
  reservations: Reservation[];
  blockCodes: string[];
}

/** Indicadores financeiros para o âmbito pedido (mesmo resultado com linhas individuais ou agregadas). */
export function computeFinance(input: FinanceInput, filter: FinanceFilter, nowPeriod: string) {
  const { year, quarter, block, typology } = filter;
  const f = { year, quarter, block };
  const aptOf = new Map(input.apartments.map((a) => [a.id, a]));
  const matchApt = (id: string) => (!block || aptOf.get(id)?.block === block) && (!typology || aptOf.get(id)?.typology === typology);
  const matchRow = (r: { block: string; aptTypology: string }) => (!block || r.block === block) && (!typology || r.aptTypology === typology);
  type Row = FinanceInput["quotaRows"][number];
  const kz = (c: number) => fromCents(c);
  const sum = (list: Row[]) => kz(list.reduce((a, q) => a + q.amountCents, 0));
  const paidSum = (list: Row[]) => kz(list.reduce((a, q) => a + q.paidCents, 0));
  const remSum = (list: Row[]) => kz(list.reduce((a, q) => a + q.remainingCents, 0));
  const count = (list: { count: number }[]) => list.reduce((a, q) => a + q.count, 0);
  const overdueOf = (list: Row[]) => list.filter((q) => isOverdue(q));
  const pendingOf = (list: Row[]) => list.filter((q) => isPending(q));

  const quotas = input.quotaRows;
  const scoped = quotas.filter((q) => inPeriod(q.period, f) && matchRow(q));
  const byStatus = (st: QuotaStatus, list = scoped) => list.filter((q) => q.status === st);

  const exp = expenseIndicators(input.expenses, { year, quarter });
  const opsCosts = input.opsTasks.filter((t) => t.area === "manutencao" && t.status === "concluida" && t.actualCost && t.executedDate && inPeriod(quarterOf(t.executedDate), f));
  const opsMaintenanceCosts = kz(opsCosts.reduce((a, t) => a + toCents(t.actualCost!), 0));

  const confirmedRes = input.reservations.filter((r) => r.status === "confirmada");
  const resPeriod = (r: Reservation) => quarterOf((r.payment?.reviewedAt ?? r.date).slice(0, 10));
  const reservationRevenue = confirmedRes.filter((r) => inPeriod(resPeriod(r), f) && matchApt(r.apartmentId)).reduce((a, r) => a + r.fee, 0);

  const periods = Array.from(new Set([...quotas.map((q) => q.period), ...input.expenses.map((e) => e.period)]))
    .filter((p) => p && (!year || parseQuarter(p).year === year) && p <= nowPeriod)
    .sort();

  const base = periods.map((period) => {
    const list = quotas.filter((q) => q.period === period && matchRow(q));
    const pq = parseQuarter(period);
    const pe = expenseIndicators(input.expenses, { year: pq.year, quarter: pq.quarter });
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
      emAtraso: remSum(overdueOf(list)),
      reservas,
      despesas: pe.total,
      despesasPagas: pe.paid,
      resultado: recebida + reservas - pe.paid,
      taxa: prevista ? Math.round((recebida / prevista) * 1000) / 10 : 0,
    };
  });
  const quarterly = base.reduce<((typeof base)[number] & { saldo: number })[]>((acc, q) => [...acc, { ...q, saldo: (acc.at(-1)?.saldo ?? 0) + q.resultado }], []);

  const byBlock = input.blockCodes.map((b) => {
    const list = scoped.filter((q) => q.block === b);
    return {
      block: b,
      label: b,
      divida: remSum(overdueOf(list)),
      porCobrar: remSum(pendingOf(list)),
      prevista: sum(list),
      recebida: paidSum(list),
      taxa: sum(list) ? Math.round((paidSum(list) / sum(list)) * 1000) / 10 : 0,
      total: count(list),
      pagas: count(list.filter((q) => q.status === "pago")),
    };
  });

  const byTypology = TYPOLOGIES.map((t) => {
    const list = scoped.filter((q) => q.typology === t);
    return { key: t, label: t, prevista: sum(list), recebida: paidSum(list), divida: remSum(overdueOf(list)), quotas: count(list) };
  });

  const expected = sum(scoped);
  const received = paidSum(scoped);
  const overdue = remSum(overdueOf(scoped));
  const pending = remSum(pendingOf(scoped));

  const scopedPayments = input.paymentRows.filter((p) => inPeriod(p.period, f) && matchRow(p));
  const approved = scopedPayments.filter((p) => p.status === "aprovado");
  const rejected = scopedPayments.filter((p) => p.status === "rejeitado");
  const inValidation = scopedPayments.filter((p) => p.status === "em_analise");

  const arrearsCount = input.arrears ? (input.arrears[arrearsKey(filter)] ?? 0) : new Set(overdueOf(scoped).map((q) => q.aptId)).size;
  const statusCounts = (["pago", "parcial", "em_analise", "pendente", "em_atraso"] as const).map((s) => ({ status: s, count: count(byStatus(s)), amount: s === "pago" ? paidSum(byStatus(s)) : s === "parcial" ? remSum(byStatus(s)) : sum(byStatus(s)) }));
  const current = quarterly.find((m) => m.period === nowPeriod);

  return {
    expected,
    received,
    receivedPayments: kz(approved.reduce((a, p) => a + p.validatedCents, 0)),
    /** por cobrar (no prazo) + dívida vencida */
    debt: overdue + pending,
    /** líquido das despesas lançadas com competência no período (todas excepto anuladas) */
    expensesTotal: exp.total,
    maintenanceTotal: exp.maintenance,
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
    pendingCount: count(pendingOf(scoped)),
    overdue,
    overdueCount: count(overdueOf(scoped)),
    partialCount: count(byStatus("parcial")),
    analysis: kz(inValidation.reduce((a, p) => a + p.amountCents, 0)),
    analysisCount: count(byStatus("em_analise")),
    approvedCount: count(approved),
    rejectedCount: count(rejected),
    paidCount: count(byStatus("pago")),
    arrearsCount,
    quarterly,
    expensesByCategory: exp.byCategory,
    byBlock,
    byTypology,
    statusCounts,
    quarterRevenue: current?.recebida ?? 0,
    quarterExpected: current?.prevista ?? 0,
    years: Array.from(new Set(quotas.map((q) => q.year))).sort(),
  };
}

/** Linhas de cálculo a partir do estado do cliente: agregados do servidor, se existirem, ou registos individuais. */
export function financeRowsOf(s: { quotas: Quota[]; payments: Payment[]; apartments: Pick<Apartment, "id" | "block" | "typology">[]; financeSummary?: FinanceAggregates | null }, today: string) {
  if (s.financeSummary) return { quotaRows: s.financeSummary.quotaGroups, paymentRows: s.financeSummary.paymentGroups, arrears: s.financeSummary.arrears };
  return { quotaRows: quotaRows(s.quotas, s.apartments, today), paymentRows: paymentRows(s.payments, s.quotas, s.apartments), arrears: undefined };
}

/** Quotas recebidas num ano (Receitas): pagamentos validados pela data de pagamento. */
export function quotaReceiptsInYear(paymentRows: PaymentGroup[], year: number) {
  return fromCents(paymentRows.filter((p) => p.status === "aprovado" && p.paidYear === year).reduce((a, p) => a + p.validatedCents, 0));
}
