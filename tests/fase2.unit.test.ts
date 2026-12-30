/**
 * Testes unitários da fase 2 (sem base de dados; dados FICTÍCIOS):
 * datas em Africa/Luanda, indicadores de despesa dos dashboards, quota/fracção no pagamento presencial,
 * calendário de reservas e notificações de publicações.
 *
 *   npm run test:fase2-unit
 */
import { createStore } from "zustand/vanilla";
import { createActions, initialAll, publicationNotifications, setDefaultSessionProvider, type DemoActions, type DemoData, type DomainSet } from "@/domain/engine";
import { expenseIndicators } from "@/domain/finance-indicators";
import { dayState } from "@/components/app/reservations/hall-calendar";
import { currentQuarter, currentYear, quarterOf, todayISO } from "@/lib/utils";
import { sumKz } from "@/lib/money";
import type { Circular, Expense, InternalNotice, Reservation, Session } from "@/types";

let pass = 0,
  fail = 0;
const ok = (name: string, cond: unknown, extra = "") => {
  if (cond) {
    pass++;
    console.log("  ✔", name);
  } else {
    fail++;
    console.log("  ✘", name, extra);
  }
};
const throws = (name: string, fn: () => unknown, match?: string) => {
  try {
    fn();
    fail++;
    console.log("  ✘", name, "(não lançou)");
  } catch (e) {
    const m = (e as Error).message;
    ok(name, !match || m.includes(match), m);
  }
};

console.log("1 Ano, trimestre e viragens em Africa/Luanda (UTC+1)");
ok("16/12/2026 → 4.º trimestre de 2026", currentQuarter(new Date("2026-12-16T10:00:00Z")) === "2026-T4");
ok("31/12/2026 22:59 UTC (23:59 em Luanda) → ainda 2026-T4", currentQuarter(new Date("2026-12-31T22:59:00Z")) === "2026-T4" && todayISO(new Date("2026-12-31T22:59:00Z")) === "2026-12-31");
ok("31/12/2026 23:30 UTC = 01/01/2027 00:30 em Luanda → 2027-T1", currentQuarter(new Date("2026-12-31T23:30:00Z")) === "2027-T1" && currentYear(new Date("2026-12-31T23:30:00Z")) === 2027);
ok("datas de calendário lidas sem fuso", quarterOf("2026-12-31") === "2026-T4" && quarterOf("2027-01-01") === "2027-T1" && quarterOf("2026-04-01") === "2026-T2");
ok("instantes convertidos para Luanda", quarterOf("2026-03-31T23:30:00Z") === "2026-T2");

console.log("2 Indicadores de despesa (fonte única dos dashboards)");
const e = (p: Partial<Expense> & Pick<Expense, "id" | "amount">): Expense => ({ date: "2026-02-10", period: "2026-T1", category: "Limpeza", description: p.id, ...p });
const list: Expense[] = [
  e({ id: "op", amount: 100000, vat: 14000, netAmount: 114000, competence: "2026-02", status: "paga", paidAmount: 114000, category: "Limpeza", familyId: "xc_limpeza" }),
  e({ id: "man", amount: 50000, vat: 7000, withholding: 3250, netAmount: 53750, competence: "2026-02", status: "paga", paidAmount: 53750, category: "Manutenção", familyId: "xc_geradores" }),
  e({ id: "fevmar", amount: 84900, netAmount: 84900, competence: "2026-02", status: "paga", paidAmount: 84900, paymentDate: "2026-03-02", payments: [{ id: "p", date: "2026-03-02", amount: 84900, by: "x", at: "" }], category: "Administração", familyId: "xc_impostos" }),
  e({ id: "pend", amount: 20000, netAmount: 20000, competence: "2026-02", status: "pendente", paidAmount: 0, category: "Jardinagem", familyId: "xc_jardinagem" }),
  e({ id: "anul", amount: 999999, netAmount: 999999, competence: "2026-02", status: "anulada", category: "Limpeza" }),
  e({ id: "legado", amount: 1000, date: "2026-02-14", category: "Elevadores" }),
];
const feb = expenseIndicators(list, { month: "2026-02" });
ok("total = líquido das não anuladas (inclui pendente e sem classificação)", feb.total === sumKz([114000, 53750, 84900, 20000, 1000]), String(feb.total));
ok("manutenção = Manutenção + Elevadores", feb.maintenance === sumKz([53750, 1000]));
ok("operacionais = total − manutenção", feb.operational === sumKz([114000, 84900, 20000]));
ok("pago (competência) exclui a pendente", feb.paid === sumKz([114000, 53750, 84900, 1000]));
ok("por pagar = pendente", feb.due === 20000 && feb.dueCount === 1);
ok("anuladas excluídas e contadas à parte", feb.voidedCount === 1 && feb.count === 5);
ok("sem classificação visível no total", feb.unclassifiedCount === 1 && feb.unclassifiedTotal === 1000);
const mar = expenseIndicators(list, { month: "2026-03" });
ok("competência Fev / pagamento Mar: total de Março (competência) não a inclui", mar.total === 0);
ok("… mas a visão de caixa de Março inclui o pagamento", mar.cashPaid === 84900);
ok("caixa de Fevereiro não inclui o pagamento feito em Março", feb.cashPaid === sumKz([114000, 53750, 1000]));
const q1 = expenseIndicators(list, { year: 2026, quarter: 1 });
ok("trimestre = soma dos meses (cada despesa uma só vez)", q1.total === sumKz([feb.total, mar.total, expenseIndicators(list, { month: "2026-01" }).total]));
ok("categorias somam o total", sumKz(q1.byCategory.map((c) => c.value)) === q1.total);

console.log("3 Pagamento presencial: a quota tem de pertencer à fracção");
let current: Session | null = null;
setDefaultSessionProvider(() => current);
const store = createStore<DemoData & DemoActions>()((set, get) => ({ ...initialAll(), ...createActions(set as unknown as DomainSet, get) }));
const S = () => store.getState();
current = { userId: "u_fin", name: "Gestor Financeiro (teste)", email: "f@teste.ao", role: "financeiro", title: "x", startedAt: "" };
throws("Gestor Financeiro não regista pagamentos presenciais (payments.register)", () => S().registerPayment({ quotaId: S().quotas[0].id, apartmentId: S().quotas[0].apartmentId, amount: 1000, method: "numerario", paidAt: todayISO(), validate: false }), "payments.register");
current = { userId: "u_ges", name: "Gestor (teste)", email: "g@teste.ao", role: "gestor", title: "x", startedAt: "" };
const openQ = S().quotas.find((q) => q.status !== "pago" && q.amount - q.paidAmount > 0 && !S().payments.some((p) => p.quotaId === q.id && p.status === "em_analise"))!;
const otherApt = S().apartments.find((a) => a.id !== openQ.apartmentId)!;
throws("quota de outra fracção recusada", () => S().registerPayment({ quotaId: openQ.id, apartmentId: otherApt.id, amount: 1000, method: "numerario", paidAt: todayISO(), validate: false }), "não pertence");
const okPay = S().registerPayment({ quotaId: openQ.id, apartmentId: openQ.apartmentId, amount: 1000, method: "numerario", paidAt: todayISO(), validate: true });
ok("quota da fracção aceite (parcial)", okPay.status === "aprovado" && S().quotas.find((q) => q.id === openQ.id)!.paidAmount === openQ.paidAmount + 1000);
const paidQ = S().quotas.find((q) => q.status === "pago")!;
throws("quota já paga recusada", () => S().registerPayment({ quotaId: paidQ.id, apartmentId: paidQ.apartmentId, amount: 1, method: "numerario", paidAt: todayISO() }), "paga");

console.log("4 Calendário de reservas: dias indisponíveis por salão");
const r = (hallId: string, date: string, status: Reservation["status"]) => ({ id: `${hallId}${date}`, hallId, date, status }) as Reservation;
const future = (n: number) => {
  const d = new Date(`${todayISO()}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
};
const rs = [r("h1", future(10), "confirmada"), r("h1", future(11), "pendente_pagamento"), r("h1", future(12), "cancelada")];
ok("reservado = indisponível", dayState(rs, "h1", future(10)).state === "reservado");
ok("bloqueio provisório = indisponível", dayState(rs, "h1", future(11)).state === "pendente");
ok("cancelada liberta o dia", dayState(rs, "h1", future(12)).state === "disponivel");
ok("outro salão tem calendário independente", dayState(rs, "h2", future(10)).state === "disponivel");
ok("hoje e passado indisponíveis para pedido", dayState(rs, "h1", todayISO()).state === "passado");

console.log("5 Notificações de publicações (circulares e comunicados)");
const base = { residents: S().residents, apartments: S().apartments, notifications: [] as DemoData["notifications"] };
const activeWithApt = base.residents.filter((x) => x.status === "activo" && x.apartmentId);
const circ: Circular = { id: "cir_teste", sequence: 99, year: 2026, number: "99/ADMLR/2026", subject: "Teste", body: "x".repeat(30), date: "2026-12-16", status: "rascunho", recipients: { mode: "todos", blocks: {}, listInBody: false }, author: "x", authorTitle: "x", updatedAt: "" };
ok("rascunho não notifica", publicationNotifications(base, { kind: "circular", item: circ }).length === 0);
const all = publicationNotifications(base, { kind: "circular", item: { ...circ, status: "publicada" } });
ok("publicada → uma notificação por morador activo", all.length === activeWithApt.length && new Set(all.map((n) => n.id)).size === all.length);
ok("título, data e ligação directa", all[0].title.includes("99/ADMLR/2026") && all[0].body.includes("16 de Dezembro de 2026") && all[0].href === "/painel/circulares/ver?id=cir_teste" && all[0].roles[0] === "morador");
ok("nova tentativa / edição não duplica", publicationNotifications({ ...base, notifications: all }, { kind: "circular", item: { ...circ, status: "publicada", subject: "Editada" } }).length === 0);
const sel = { ...circ, id: "cir_sel", status: "publicada" as const, recipients: { mode: "seleccao" as const, blocks: { "03": [] }, listInBody: false } };
const bloco3 = publicationNotifications(base, { kind: "circular", item: sel });
ok("selecção por bloco respeitada", bloco3.length > 0 && bloco3.every((n) => base.apartments.find((a) => a.id === activeWithApt.find((x) => x.id === n.residentId)?.apartmentId)?.block === "03"));
const wider = publicationNotifications({ ...base, notifications: bloco3 }, { kind: "circular", item: { ...sel, recipients: { mode: "seleccao", blocks: { "03": [], "04": [] }, listInBody: false } } });
ok("alargar destinatários notifica só os novos", wider.length > 0 && wider.every((n) => !bloco3.some((x) => x.id === n.id)));
const notice: InternalNotice = { id: "not_teste", title: "Corte de água", body: "Aviso de teste", category: "Geral", date: "2026-12-16", visibility: "moradores", status: "publicado", author: "x", updatedAt: "" };
const nn = publicationNotifications(base, { kind: "notice", item: notice });
ok("comunicado publicado notifica com ligação ao comunicado", nn.length === activeWithApt.length && nn[0].href === "/painel/comunicados?id=not_teste");
ok("comunicado retirado não notifica", publicationNotifications(base, { kind: "notice", item: { ...notice, status: "retirado" } }).length === 0);
ok("identificadores cabem na coluna (≤ 80)", [...all, ...nn].every((n) => n.id.length <= 80));
current = { userId: "u_adm", name: "Administrador (teste)", email: "a@teste.ao", role: "administrador", title: "x", startedAt: "" };
const before = S().notifications.length;
S().saveCircular({ ...circ, id: "cir_motor", sequence: 98, number: "98/ADMLR/2026" });
ok("motor: guardar rascunho não notifica", S().notifications.length === before);
S().saveCircular({ ...circ, id: "cir_motor", sequence: 98, number: "98/ADMLR/2026", status: "publicada" });
const afterPub = S().notifications.length;
ok("motor: publicar notifica os moradores", afterPub - before === activeWithApt.length);
S().saveCircular({ ...circ, id: "cir_motor", sequence: 98, number: "98/ADMLR/2026", status: "publicada", subject: "Editada depois de publicada" });
ok("motor: editar publicada não duplica", S().notifications.length === afterPub);

console.log(`\n${pass} passaram · ${fail} falharam`);
if (fail) process.exit(1);
