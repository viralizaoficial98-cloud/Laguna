/**
 * Testes unitários (sem base de dados) da 1.ª fase: despesas por família/subfamília, fornecedor habitual
 * ou ocasional, competência explícita, mapas mensal/trimestral, conferência das folhas salariais e permissões.
 * Todos os nomes e valores são FICTÍCIOS.
 *
 *   npm run test:despesas-unit
 */
import { createStore } from "zustand/vanilla";
import { createActions, initialAll, setDefaultSessionProvider, type DemoActions, type DemoData, type DomainSet } from "@/domain/engine";
import { competenceOf, monthlyMap, quarterMap, familyTotals, UNCLASSIFIED_ID, mapExportRows, toCsv, MAP_HEAD } from "@/domain/expense-maps";
import { checkLine, grossFromParts, sheetTotals, emptyValues, type PayrollValues } from "@/domain/payroll";
import { netOf, roundKz, sumKz, toCents, netDifference, isKz } from "@/lib/money";
import { projectFor } from "@/server/projection";
import { can } from "@/config/permissions";
import { canAccess } from "@/config/navigation";
import { fromRow, toRow } from "@/server/mapping";
import { stable } from "@/server/state";
import type { Expense, Role, Session } from "@/types";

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
let current: Session | null = null;
setDefaultSessionProvider(() => current);
const as = (role: Role) => (current = { userId: `u_${role}`, name: `Teste ${role}`, email: `${role}@teste.ao`, role, title: role, startedAt: "" });
const store = createStore<DemoData & DemoActions>()((set, get) => ({ ...initialAll(), ...createActions(set as unknown as DomainSet, get) }));
const S = () => store.getState();
// sem despesas de demonstração: os mapas ficam só com os lançamentos deste teste
store.setState({ expenses: [] });

console.log("1 Aritmética monetária exacta (Kz, 2 casas)");
ok("0,1 + 0,2 = 0,3", sumKz([0.1, 0.2]) === 0.3);
ok("arredondamento meio cêntimo para longe de zero", roundKz(1.005) === 1.01 && roundKz(2.675) === 2.68);
ok("líquido = valor + IVA − retenção", netOf(184775, 25868.5, 12010.38) === 198633.12);
ok("sem IVA nem retenção", netOf(100000) === 100000);
ok("isKz recusa 3 casas decimais", isKz(10.25) && !isKz(10.255));
ok("soma de muitos valores sem erro de vírgula flutuante", sumKz(Array(1000).fill(0.01)) === 10 && toCents(19298.25) === 1929825);

console.log("2 Lançamento: fornecedor habitual e ocasional (colaboradora administrativa)");
as("gestor");
const sup = S().saveSupplier({ id: "", name: "Fornecedor Habitual Fictício, Lda", nif: "5000000001", active: true, createdAt: "" });
as("assistente");
const habitual = S().addExpense({
  date: "2026-02-10",
  supplierKind: "habitual",
  supplierId: sup.id,
  invoiceRef: "FT 2026/001",
  invoiceDate: "2026-02-05",
  paymentDate: "2026-02-10",
  status: "paga",
  competence: "2026-02",
  description: "Consumo de energia (teste)",
  category: "Administração",
  familyId: "xc_energia",
  subfamilyId: "xc_energia_ende",
  amount: 1000000,
  vat: 140000,
  withholding: 0,
});
ok("habitual: nome e NIF do cadastro", habitual.supplierName === sup.name && habitual.nif === "5000000001" && habitual.supplierKind === "habitual");
ok("habitual: paga com pagamento registado", habitual.status === "paga" && habitual.paidAmount === 1140000 && habitual.payments?.length === 1);
ok("categoria dos indicadores segue a família", habitual.category === "Energia e água");
const cloro = S().addExpense({
  date: "2026-02-20",
  supplierKind: "ocasional",
  supplierName: "Prestador Ocasional Fictício",
  nif: "999999999",
  invoiceRef: "R 12",
  invoiceDate: "2026-02-20",
  paymentDate: "2026-02-20",
  status: "paga",
  competence: "2026-02",
  description: "Compra de cloro (teste)",
  category: "Administração",
  familyId: "xc_piscina",
  subfamilyId: "xc_piscina_cloro",
  amount: 50000,
  vat: 7000,
});
ok("ocasional: sem fornecedor do cadastro, nome manual", cloro.supplierKind === "ocasional" && !cloro.supplierId && cloro.supplierName === "Prestador Ocasional Fictício");
ok("cloro: Produtos de piscina → Cloro", cloro.familyId === "xc_piscina" && cloro.subfamilyId === "xc_piscina_cloro" && cloro.category === "Manutenção");
ok("ocasional não cria fornecedor no cadastro", S().suppliers.length === 1);
throws("ocasional exige identificação", () => S().addExpense({ date: "2026-02-20", supplierKind: "ocasional", supplierName: " ", description: "x", category: "Limpeza", familyId: "xc_limpeza", subfamilyId: "xc_limpeza_produtos", amount: 10, competence: "2026-02" }), "prestador ocasional");
throws("subfamília de outra família é recusada", () => S().addExpense({ date: "2026-02-20", description: "x", category: "Limpeza", familyId: "xc_agua", subfamilyId: "xc_piscina_cloro", amount: 10, competence: "2026-02" }), "não pertence");
throws("família com subfamílias exige subfamília", () => S().addExpense({ date: "2026-02-20", description: "x", category: "Limpeza", familyId: "xc_agua", amount: 10, competence: "2026-02" }), "subfamília");
throws("3 casas decimais recusadas", () => S().addExpense({ date: "2026-02-20", description: "x", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 10.005, competence: "2026-02" }), "duas casas");
throws("paga sem data de pagamento é recusada", () => S().addExpense({ date: "2026-02-20", description: "x", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 10, status: "paga", competence: "2026-02" }), "data do pagamento");
throws("competência inválida", () => S().addExpense({ date: "2026-02-20", description: "x", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 10, competence: "2026-13" }), "Competência");

console.log("3 Líquido apurado pela administração (arredondamento a conferir)");
const arred = S().addExpense({ date: "2026-03-27", supplierKind: "ocasional", supplierName: "Recolha Fictícia", description: "Recolha de lixo (teste)", category: "Limpeza", familyId: "xc_limpeza", subfamilyId: "xc_limpeza_lixo", amount: 184775, vat: 25868.5, withholding: 12010.38, netAmount: 198633.13, competence: "2026-03", paymentDate: "2026-03-27", status: "paga" });
ok("líquido apurado guardado tal como registado", arred.netAmount === 198633.13 && netDifference(arred) === 0.01);
ok("diferença fica no histórico", (arred.history ?? []).some((h) => h.text.includes("difere do cálculo")));
throws("diferença > 1 Kz recusada", () => S().addExpense({ date: "2026-03-01", description: "x", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 100, netAmount: 150, competence: "2026-03" }), "mais de 1 Kz");

console.log("4 Despesa do mapa de Fevereiro paga em Março (competência ≠ data de pagamento)");
const agt = S().addExpense({ date: "2026-03-02", supplierKind: "ocasional", supplierName: "Estado (teste)", description: "Retenção na fonte de Fevereiro (teste)", category: "Administração", familyId: "xc_impostos", subfamilyId: "xc_impostos_retencoes", invoiceDate: "2026-02-28", paymentDate: "2026-03-02", status: "paga", competence: "2026-02", amount: 84900 });
ok("período (trimestre) segue a competência", agt.period === "2026-T1" && agt.competence === "2026-02");
const febC = monthlyMap(S().expenses, S().expenseClasses, "2026-02", "competencia");
const marC = monthlyMap(S().expenses, S().expenseClasses, "2026-03", "competencia");
const febP = monthlyMap(S().expenses, S().expenseClasses, "2026-02", "pagamento");
const marP = monthlyMap(S().expenses, S().expenseClasses, "2026-03", "pagamento");
ok("competência: aparece no mapa de Fevereiro", febC.rows.some((r) => r.id === agt.id) && !marC.rows.some((r) => r.id === agt.id));
ok("caixa: aparece em Março (data efectiva de pagamento)", marP.rows.some((r) => r.id === agt.id) && !febP.rows.some((r) => r.id === agt.id));
ok("data de pagamento visível e marcada como paga noutro mês", febC.rows.find((r) => r.id === agt.id)?.paymentDate === "2026-03-02" && febC.rows.find((r) => r.id === agt.id)?.paidInOtherMonth === true);
ok("totais de Fevereiro (competência)", febC.totals.amount === sumKz([1000000, 50000, 84900]) && febC.totals.net === sumKz([1140000, 57000, 84900]) && febC.totals.vat === 147000);

console.log("5 Resumo por família e subfamília");
const piscina = febC.families.find((f) => f.id === "xc_piscina");
ok("Produtos de piscina → Cloro no resumo de Fevereiro", piscina?.net === 57000 && piscina.subfamilies.some((s) => s.id === "xc_piscina_cloro" && s.net === 57000));
ok("soma das famílias = total do mapa", sumKz(febC.families.map((f) => f.net)) === febC.totals.net);
ok("soma das subfamílias = família", febC.families.every((f) => sumKz(f.subfamilies.map((s) => s.net)) === f.net));

console.log("6 Consolidado trimestral = soma dos três mapas mensais");
S().addExpense({ date: "2026-04-10", supplierKind: "ocasional", supplierName: "Outro Fictício", description: "Abril (teste)", category: "Limpeza", familyId: "xc_limpeza", subfamilyId: "xc_limpeza_produtos", amount: 33917.62, vat: 2346.32, competence: "2026-04", paymentDate: "2026-04-30", status: "paga" });
const q1 = quarterMap(S().expenses, S().expenseClasses, 2026, 1, "competencia");
ok("T1: soma dos meses = trimestre (todas as colunas)", q1.consistent);
ok("T1 total = Fev + Mar", q1.total.net === sumKz([febC.totals.net, marC.totals.net]));
ok("Janeiro sem lançamentos é reportado (comparação incompleta)", q1.emptyMonths.includes("2026-01"));
ok("Abril pertence ao 2.º trimestre", !q1.months.some((m) => m.rows.some((r) => r.competence === "2026-04")) && quarterMap(S().expenses, S().expenseClasses, 2026, 2).total.count === 1);
const q1p = quarterMap(S().expenses, S().expenseClasses, 2026, 1, "pagamento");
ok("T1 (caixa) também consistente", q1p.consistent && q1p.total.paid === sumKz([febP.totals.paid, marP.totals.paid]));
ok("famílias do trimestre somam o total", sumKz(q1.families.map((f) => f.total.net)) === q1.total.net);

console.log("7 Registos anteriores: por classificar e competência por rever");
const legacy: Expense = { id: "exp_legacy_test", date: "2026-02-14", period: "2026-T1", category: "Limpeza", description: "Registo anterior (teste)", amount: 1234.56 };
store.setState({ expenses: [legacy, ...S().expenses] });
const febL = monthlyMap(S().expenses, S().expenseClasses, "2026-02", "competencia");
const row = febL.rows.find((r) => r.id === legacy.id);
ok("continua consultável e incluído nos totais", !!row && febL.totals.amount === sumKz([febC.totals.amount, 1234.56]));
ok("indicação de pendência (classificação e competência)", row?.unclassified === true && row.competenceReview && febL.pendingClassification === 1 && febL.pendingCompetence === 1);
ok("agrupado em 'Por classificar' com a categoria anterior", febL.families.some((f) => f.id === UNCLASSIFIED_ID && f.subfamilies[0].name.includes("Limpeza")));
ok("regra existente: competência = mês da data do registo", competenceOf(legacy).month === "2026-02" && competenceOf(legacy).review);
as("assistente");
ok("confirmar competência", S().confirmExpenseCompetence([legacy.id], "2026-02") === 1 && !competenceOf(S().expenses.find((e) => e.id === legacy.id)!).review);
S().updateExpense(legacy.id, { familyId: "xc_limpeza", subfamilyId: "xc_limpeza_produtos" }, "classificação");
ok("classificar registo anterior", S().expenses.find((e) => e.id === legacy.id)?.familyId === "xc_limpeza");
throws("estado só muda por aprovação/pagamento/anulação", () => S().updateExpense(habitual.id, { status: "anulada" }), "estado");
S().updateExpense(habitual.id, { payrollSheetId: "pay_fake" } as Partial<Expense>);
ok("vínculo à folha não é alterável por updateExpense", !S().expenses.find((e) => e.id === habitual.id)?.payrollSheetId);
ok("famílias do dashboard (familyTotals) somam as despesas válidas", sumKz(familyTotals(S().expenses, S().expenseClasses).map((f) => f.net)) === sumKz(S().expenses.filter((e) => e.status !== "anulada").map((e) => e.netAmount ?? e.amount)));
const csv = toCsv(MAP_HEAD, mapExportRows(febL));
ok("CSV do mapa com separador ; e vírgula decimal", csv.includes(";") && csv.includes("57000,00"));

console.log("8 Permissões da colaboradora administrativa (assistente)");
const pending = S().addExpense({ date: "2026-03-05", supplierKind: "ocasional", supplierName: "Fictício", description: "Pendente (teste)", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 1000, competence: "2026-03" });
throws("assistente não aprova", () => S().approveExpense(pending.id), "não autorizada");
throws("assistente não paga", () => S().payExpense(pending.id, { date: "2026-03-06", amount: 1000 }), "não autorizada");
throws("assistente não anula", () => S().voidExpense(pending.id, "x"), "não autorizada");
throws("assistente não altera a lista de famílias", () => S().saveExpenseClass({ name: "Nova" }), "não autorizada");
throws("assistente não aprova na criação", () => S().addExpense({ date: "2026-03-05", description: "x", category: "Limpeza", familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 1, status: "aprovada", competence: "2026-03" }), "não autorizada");
as("gestor");
S().payExpense(pending.id, { date: "2026-03-06", amount: 400.1 });
S().payExpense(pending.id, { date: "2026-03-07", amount: 599.9 });
ok("pagamentos parciais exactos liquidam a despesa", S().expenses.find((e) => e.id === pending.id)?.status === "paga");
const fam = S().saveExpenseClass({ name: "Família de teste", legacyCategory: "Manutenção" });
const sub = S().saveExpenseClass({ name: "Subfamília de teste", parentId: fam.id });
ok("gestor completa a lista aprovada", sub.parentId === fam.id && fam.legacyCategory === "Manutenção");
throws("nome repetido na mesma família recusado", () => S().saveExpenseClass({ name: "subfamilia de teste", parentId: fam.id }), "Já existe");
as("morador");
throws("morador não lança despesas", () => S().addExpense({ date: "2026-03-05", description: "x", category: "Limpeza", amount: 1, competence: "2026-03" }), "não autorizada");

console.log("9 Matriz de permissões e projecção por perfil");
const roles: Role[] = ["administrador", "gestor", "financeiro", "morador", "porteiro", "assistente"];
const who = (p: Parameters<typeof can>[1]) => roles.filter((r) => can(r, p)).join(",");
ok("detalhe salarial: Administrador, Gestor, assistente e Gestor Financeiro (consulta)", who("payroll.view") === "administrador,gestor,financeiro,assistente");
ok("fichas de trabalhadores: consulta também pelo Gestor Financeiro", who("staff.view") === "administrador,gestor,financeiro,assistente");
ok("criar/alterar trabalhadores e folhas: sem o Gestor Financeiro", !who("staff.manage").includes("financeiro") && !who("payroll.manage").includes("financeiro") && !who("payroll.validate").includes("financeiro"));
ok("validar folhas: Administrador e Gestor", who("payroll.validate") === "administrador,gestor");
ok("lançar despesas: Financeiro, Gestor e assistente", who("expenses.record") === "gestor,financeiro,assistente");
ok("aprovar/pagar continua Financeiro e Gestor", who("expenses.manage") === "gestor,financeiro");
ok("morador e portaria sem pessoal, folhas nem despesas", ["staff.view", "payroll.view", "expenses.view", "expenses.record"].every((p) => !can("morador", p as never) && !can("porteiro", p as never)));
ok("rotas: morador sem mapas, pessoal e famílias", !canAccess("morador", "/painel/despesas/mapas") && !canAccess("morador", "/painel/pessoal/folhas") && !canAccess("morador", "/painel/despesas/familias") && !canAccess("morador", "/painel/despesas"));
ok("rotas: assistente com despesas, mapas e pessoal; sem quotas e auditoria", canAccess("assistente", "/painel/despesas") && canAccess("assistente", "/painel/despesas/mapas") && canAccess("assistente", "/painel/pessoal/folhas") && !canAccess("assistente", "/painel/quotas") && !canAccess("assistente", "/painel/auditoria"));
ok("rotas: gestor com pessoal e mapas", canAccess("gestor", "/painel/pessoal/trabalhadores") && canAccess("gestor", "/painel/despesas/mapas"));
const d = S();
const mk = (role: Role, residentId?: string): Session => ({ userId: `u_${role}`, name: role, email: `${role}@x`, role, title: role, residentId, startedAt: "" });
const pa = projectFor(mk("assistente"), d);
ok("projecção assistente: despesas, famílias e fornecedores", pa.expenses.length === d.expenses.length && pa.expenseClasses.length === d.expenseClasses.length && pa.suppliers.length === d.suppliers.length);
ok("projecção assistente: sem moradores, quotas, pagamentos, visitas", pa.residents.length === 0 && pa.quotas.length === 0 && pa.payments.length === 0 && pa.visits.length === 0 && pa.audit.length === 0);
ok("projecção morador/portaria: sem famílias nem despesas", projectFor(mk("morador", "res_demo"), d).expenseClasses.length === 0 && projectFor(mk("porteiro"), d).expenseClasses.length === 0);

console.log("10 Mapeamento domínio ↔ base de dados");
const back = fromRow("expenses", toRow("expenses", agt as unknown as Record<string, unknown>)) as unknown as Expense;
ok("competência, família, subfamília e tipo de fornecedor preservados", back.competence === "2026-02" && back.familyId === "xc_impostos" && back.subfamilyId === "xc_impostos_retencoes" && back.supplierKind === "ocasional");
ok("famílias de despesa: ida e volta", stable(fromRow("expenseClasses", toRow("expenseClasses", d.expenseClasses[0] as unknown as Record<string, unknown>))) === stable(d.expenseClasses[0]));

console.log("11 Folhas salariais: conferência aritmética (valores fictícios)");
const line = (p: Partial<PayrollValues>): PayrollValues => ({ ...emptyValues(), ...p });
const a = line({ baseSalary: 200000, otherSubsidies: 50000, grossSalary: 250000, irtBase: 242500, irt: 30000.5, inssWorker: 7500, inssEmployer: 20000, advances: 10000, netPay: 202499.5 });
ok("ilíquido = soma das parcelas", grossFromParts(a) === 250000);
ok("linha conferida sem avisos", checkLine(a).length === 0, JSON.stringify(checkLine(a)));
const b = { ...a, netPay: 202500 };
ok("líquido divergente gera aviso (não bloqueia)", checkLine(b).some((c) => c.level === "aviso" && c.text.includes("Líquido")));
const c = line({ baseSalary: 100000, grossSalary: 100000, inssWorker: 3000, inssEmployer: 8000, netPay: 97000.01 });
const t = sheetTotals([a, c]);
ok("totais exactos da folha", t.netPay === 299499.51 && t.grossSalary === 350000 && t.inssEmployer === 28000 && t.employerCost === 378000 && t.count === 2);
ok("ilíquido divergente gera aviso", checkLine(line({ baseSalary: 1000, grossSalary: 900, netPay: 900 })).some((x) => x.text.includes("Ilíquido")));

console.log(`\n${pass} passaram · ${fail} falharam`);
if (fail) process.exit(1);
