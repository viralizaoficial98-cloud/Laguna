/**
 * Testes de integração da 1.ª fase (Despesas, mapas, Gestão de Pessoal e permissões) contra um servidor
 * em execução e uma base de dados de TESTE. Todos os nomes, NIF e valores são FICTÍCIOS.
 *
 *   BASE_URL=http://localhost:3100 npm run test:despesas
 */
import "dotenv/config";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { BASE, Client, activate, counts, ok, pw } from "./helpers";

type Exp = { id: string; description: string; familyId?: string; subfamilyId?: string; supplierKind?: string; supplierId?: string; competence?: string; payrollSheetId?: string; status?: string; amount: number };
type MapRes = { map: { rows: { id: string }[]; totals: { amount: number; net: number; paid: number; count: number }; families: { id: string; net: number; subfamilies: { id: string; net: number }[] }[] } };
const tag = Date.now().toString(36);

async function main() {
  console.log(`Servidor: ${BASE}\n`);
  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    ok(`login — ${u.role}`, (await C[u.role].login(u.email, p)).status === 200);
  }
  const [adm, ges, fin, mor, por] = (["administrador", "gestor", "financeiro", "morador", "porteiro"] as const).map((r) => C[r]);
  const anon = new Client("anon");

  // ————— colaboradora administrativa (perfil assistente) criada pelo Gestor —————
  console.log("\n0 Perfil da colaboradora administrativa");
  const email = `colaboradora.${tag}@teste.ao`;
  const mk = await ges.req("/api/users", { method: "POST", json: { name: "Colaboradora Teste", email, role: "assistente" } });
  ok("Gestor cria conta de Assistente Administrativa", mk.status === 201 || mk.status === 200, `${mk.status} ${mk.text.slice(0, 200)}`);
  const p = pw();
  ok("activação", await activate(email, p));
  const ast = new Client("assistente");
  ok("login da colaboradora", (await ast.login(email, p)).status === 200);
  const histBefore = await prisma.expense.aggregate({ _count: true, _sum: { amount: true }, where: { createdBy: { not: "Colaboradora Teste" } } });

  // ————— 1. lançamentos —————
  console.log("\n1 Fornecedor habitual e ocasional");
  const supRes = await ast.action("saveSupplier", { id: "", name: `Fornecedor Habitual ${tag}`, nif: `50${tag}`.slice(0, 12), active: true, createdAt: "" });
  ok("colaboradora regista fornecedor habitual", supRes.status === 200, supRes.text.slice(0, 200));
  const sup = ((supRes.data.state as { suppliers: { id: string; name: string }[] }).suppliers ?? []).find((s) => s.name === `Fornecedor Habitual ${tag}`)!;
  const add = (e: Record<string, unknown>) => ast.action("addExpense", { category: "Administração", ...e });
  const r1 = await add({ date: "2026-02-10", supplierKind: "habitual", supplierId: sup.id, invoiceRef: `FT-${tag}`, invoiceDate: "2026-02-05", paymentDate: "2026-02-10", status: "paga", competence: "2026-02", description: `Energia ${tag}`, familyId: "xc_energia", subfamilyId: "xc_energia_ende", amount: 1000000, vat: 140000 });
  ok("despesa de fornecedor habitual", r1.status === 200, r1.text.slice(0, 300));
  const r2 = await add({ date: "2026-02-20", supplierKind: "ocasional", supplierName: `Prestador Ocasional ${tag}`, nif: "123456789", paymentDate: "2026-02-20", status: "paga", competence: "2026-02", description: `Cloro ${tag}`, familyId: "xc_piscina", subfamilyId: "xc_piscina_cloro", amount: 50000, vat: 7000 });
  ok("despesa de fornecedor ocasional", r2.status === 200, r2.text.slice(0, 300));
  let st = await ast.state();
  const exps = st.expenses as unknown as Exp[];
  const cloro = exps.find((e) => e.description === `Cloro ${tag}`)!;
  ok("cloro: Produtos de piscina → Cloro, fornecedor ocasional", cloro.familyId === "xc_piscina" && cloro.subfamilyId === "xc_piscina_cloro" && cloro.supplierKind === "ocasional" && !cloro.supplierId);
  ok("ocasional não entra no cadastro de fornecedores", !(st.suppliers as unknown as { name: string }[]).some((s) => s.name.includes("Prestador Ocasional")));
  const bad = await add({ date: "2026-02-20", description: "x", familyId: "xc_agua", subfamilyId: "xc_piscina_cloro", amount: 1, competence: "2026-02" });
  ok("servidor recusa subfamília de outra família", bad.status === 422, bad.text.slice(0, 200));

  // ————— 2. Fevereiro pago em Março —————
  console.log("\n2 Mapa de Fevereiro com pagamento em Março");
  const r3 = await add({ date: "2026-03-02", supplierKind: "ocasional", supplierName: `Estado ${tag}`, description: `Retenção Fev ${tag}`, familyId: "xc_impostos", subfamilyId: "xc_impostos_retencoes", invoiceDate: "2026-02-28", paymentDate: "2026-03-02", status: "paga", competence: "2026-02", amount: 84900 });
  ok("lançamento com competência Fevereiro e pagamento a 02/03", r3.status === 200, r3.text.slice(0, 200));
  st = await ast.state();
  const agt = (st.expenses as unknown as Exp[]).find((e) => e.description === `Retenção Fev ${tag}`)!;
  const map = async (c: Client, q: string) => (await c.req(`/api/expenses/map?${q}`)).data as unknown as MapRes;
  const febC = await map(ast, "year=2026&month=2&basis=competencia");
  const marC = await map(ast, "year=2026&month=3&basis=competencia");
  const febP = await map(ast, "year=2026&month=2&basis=pagamento");
  const marP = await map(ast, "year=2026&month=3&basis=pagamento");
  ok("competência: aparece em Fevereiro, não em Março", febC.map.rows.some((r) => r.id === agt.id) && !marC.map.rows.some((r) => r.id === agt.id));
  ok("data de pagamento: aparece em Março, não em Fevereiro", marP.map.rows.some((r) => r.id === agt.id) && !febP.map.rows.some((r) => r.id === agt.id));
  const pis = febC.map.families.find((f) => f.id === "xc_piscina");
  ok("resumo de Fevereiro: Produtos de piscina → Cloro inclui a compra", !!pis && pis.subfamilies.some((s) => s.id === "xc_piscina_cloro" && s.net >= 57000));
  const famSum = Math.round(febC.map.families.reduce((a, f) => a + f.net * 100, 0));
  ok("soma das famílias = total do mapa", famSum === Math.round(febC.map.totals.net * 100));

  // ————— 3. trimestral —————
  console.log("\n3 Consolidado trimestral");
  await add({ date: "2026-04-10", supplierKind: "ocasional", supplierName: `Abril ${tag}`, description: `Abril ${tag}`, familyId: "xc_limpeza", subfamilyId: "xc_limpeza_produtos", amount: 1000, competence: "2026-04", paymentDate: "2026-04-10", status: "paga" });
  const jan = await map(ast, "year=2026&month=1&basis=competencia");
  const q1 = (await ast.req("/api/expenses/quarter?year=2026&quarter=1&basis=competencia")).data as unknown as { map: { total: { net: number; count: number }; consistent: boolean; emptyMonths: string[] } };
  const sumMonths = Math.round((jan.map.totals.net + febC.map.totals.net + marC.map.totals.net) * 100);
  ok("T1 = Jan + Fev + Mar (API)", q1.map.consistent && Math.round(q1.map.total.net * 100) === sumMonths);
  if (jan.map.totals.count === 0) console.log("  ℹ Janeiro sem lançamentos na base de teste — a comparação do 1.º trimestre com o histórico fica incompleta.");
  ok("Janeiro vazio é assinalado pelo consolidado quando não há lançamentos", jan.map.totals.count > 0 || q1.map.emptyMonths.includes("2026-01"));
  const q2 = (await ast.req("/api/expenses/quarter?year=2026&quarter=2")).data as unknown as { map: { months: { rows: { id: string }[] }[] } };
  ok("Abril no 2.º trimestre", q2.map.months[0].rows.length >= 1);

  // ————— 4. históricos e dashboard —————
  console.log("\n4 Dados históricos preservados");
  const histAfter = await prisma.expense.aggregate({ _count: true, _sum: { amount: true }, where: { createdBy: { not: "Colaboradora Teste" } } });
  ok("despesas anteriores intactas (contagem e soma)", histAfter._count === histBefore._count && String(histAfter._sum.amount) === String(histBefore._sum.amount));
  const gs = await ges.state();
  ok("Gestor continua a ver despesas, receitas (quotas/pagamentos) e famílias", (gs.expenses as unknown[]).length >= histBefore._count && (gs.quotas as unknown[]).length > 0 && (gs.expenseClasses as unknown[]).length >= 48);
  ok("receitas acessíveis ao Gestor", (await ges.req("/api/revenues?year=2026")).status === 200);
  ok("mapas acessíveis a Admin, Gestor e Financeiro", (await adm.req("/api/expenses/map?year=2026&month=2")).status === 200 && (await ges.req("/api/expenses/map?year=2026&month=2")).status === 200 && (await fin.req("/api/expenses/quarter?year=2026&quarter=1")).status === 200);

  // ————— 5. Gestão de Pessoal —————
  console.log("\n5 Trabalhadores e folhas por equipa");
  const teams = ((await ast.req("/api/staff/teams")).data.teams as { id: string; name: string }[]) ?? [];
  ok("equipas iniciais", ["Administração", "Limpeza", "Segurança"].every((n) => teams.some((t) => t.name === n)));
  const workerIds: Record<string, string[]> = {};
  for (const t of teams) {
    workerIds[t.id] = [];
    for (const i of [1, 2]) {
      const r = await ast.req("/api/staff/workers", { method: "POST", json: { name: `Trabalhador ${t.name} ${i} ${tag}`, jobTitle: i === 1 ? "Chefe de equipa" : "Auxiliar", email: `t${i}.${tag}@teste.ao`, teamId: t.id, status: "activo" } });
      ok(`ficha criada — ${t.name} ${i}`, r.status === 201, r.text.slice(0, 200));
      workerIds[t.id].push(r.data.id as string);
    }
  }
  ok("email inválido recusado", (await ast.req("/api/staff/workers", { method: "POST", json: { name: "X", jobTitle: "Y", email: "nao-email", teamId: teams[0].id } })).status === 400);
  const year = 2040 + (Date.now() % 60); // ano fictício (variável por execução) para não colidir com dados reais nem com execuções anteriores
  const sheets: Record<string, string> = {};
  for (const t of teams) {
    const r = await ast.req("/api/payroll", { method: "POST", json: { year, month: 8, teamId: t.id } });
    ok(`folha de Agosto — ${t.name}`, r.status === 201, r.text.slice(0, 200));
    sheets[t.id] = r.data.id as string;
  }
  ok("folha duplicada (mês + equipa) recusada", (await ast.req("/api/payroll", { method: "POST", json: { year, month: 8, teamId: teams[0].id } })).status === 409);
  const vals = (base: number) => ({ baseSalary: base, otherSubsidies: 10000, grossSalary: base + 10000, irtBase: base + 10000 - 3000, irt: 5000.25, inssWorker: 3000, inssEmployer: 8000, advances: 1000, netPay: base + 10000 - 5000.25 - 3000 - 1000 });
  const expectedNet: Record<string, number> = {};
  for (const t of teams) {
    const lines = workerIds[t.id].map((w, i) => ({ workerId: w, values: vals(100000 * (i + 1)) }));
    const r = await ast.req(`/api/payroll/${sheets[t.id]}`, { method: "PATCH", json: { lines } });
    ok(`valores registados — ${t.name}`, r.status === 200, r.text.slice(0, 200));
    const d = (await ast.req(`/api/payroll/${sheets[t.id]}`)).data as { totals: { netPay: number; grossSalary: number; employerCost: number; count: number }; lines: { checks: unknown[] }[] };
    expectedNet[t.id] = (100000 + 10000 - 9000.25) + (200000 + 10000 - 9000.25);
    ok(`totais conferidos — ${t.name}`, d.totals.count === 2 && d.totals.netPay === Math.round(expectedNet[t.id] * 100) / 100 && d.totals.grossSalary === 320000 && d.totals.employerCost === 336000 && d.lines.every((l) => l.checks.length === 0), JSON.stringify(d.totals));
  }
  const csv = await ast.req(`/api/payroll/${sheets[teams[0].id]}/export`);
  ok("exportação CSV da folha", csv.status === 200 && (csv.headers.get("content-type") ?? "").includes("text/csv") && csv.text.includes("TOTAL"));
  ok("colaboradora não valida folhas", (await ast.req(`/api/payroll/${sheets[teams[0].id]}/status`, { method: "POST", json: { action: "validate" } })).status === 403);
  ok("Gestor valida a folha", (await ges.req(`/api/payroll/${sheets[teams[0].id]}/status`, { method: "POST", json: { action: "validate" } })).status === 200);
  ok("folha validada não pode ser alterada", (await ast.req(`/api/payroll/${sheets[teams[0].id]}`, { method: "PATCH", json: { notes: "x" } })).status === 409);
  ok("reabrir exige motivo", (await adm.req(`/api/payroll/${sheets[teams[0].id]}/status`, { method: "POST", json: { action: "reopen" } })).status === 400);

  // ————— 6. vínculo do pagamento salarial sem dupla contagem —————
  console.log("\n6 Pagamento salarial vinculado à folha");
  const adminTeam = teams.find((t) => t.name === "Administração")!;
  const r4 = await add({ date: `${year}-08-28`.replace(String(year), "2026"), supplierKind: "ocasional", supplierName: "Trabalhadores", description: `Salários Agosto ${tag}`, familyId: "xc_pessoal", subfamilyId: "xc_pessoal_salarios", competence: `${year}-08`, amount: expectedNet[adminTeam.id] });
  ok("salários já lançados em Despesas", r4.status === 200, r4.text.slice(0, 200));
  const before = await prisma.expense.count({ where: { subfamilyId: "xc_pessoal_salarios", competence: `${year}-08` } });
  const dup = await ast.req(`/api/payroll/${sheets[adminTeam.id]}/expense`, { method: "POST", json: { mode: "create" } });
  const cands = (dup.data.candidates as { id: string }[]) ?? [];
  ok("criar novo lançamento é recusado e propõe o existente", dup.status === 409 && cands.length === 1, `${dup.status} ${dup.text.slice(0, 200)}`);
  const link = await ast.req(`/api/payroll/${sheets[adminTeam.id]}/expense`, { method: "POST", json: { mode: "link", expenseId: cands[0]?.id } });
  ok("lançamento existente reutilizado (vinculado)", link.status === 200, link.text.slice(0, 200));
  const other = teams.find((t) => t.name === "Limpeza")!;
  ok("o mesmo lançamento não pode pagar outra folha", (await ast.req(`/api/payroll/${sheets[other.id]}/expense`, { method: "POST", json: { mode: "link", expenseId: cands[0]?.id } })).status === 409);
  ok("folha já vinculada não gera segundo lançamento", (await ast.req(`/api/payroll/${sheets[adminTeam.id]}/expense`, { method: "POST", json: { mode: "create", confirmNew: true } })).status === 409);
  const gen = await ast.req(`/api/payroll/${sheets[other.id]}/expense`, { method: "POST", json: { mode: "create", paymentDate: "2026-08-30" } });
  ok("folha da Limpeza gera o seu lançamento (Pessoal → Salários)", gen.status === 200, gen.text.slice(0, 200));
  const after = await prisma.expense.count({ where: { subfamilyId: "xc_pessoal_salarios", competence: `${year}-08` } });
  ok("sem dupla contagem: um lançamento por folha", after === before + 1 && after === 2, `${before} → ${after}`);
  st = await ast.state();
  const linked = (st.expenses as unknown as Exp[]).filter((e) => e.payrollSheetId);
  ok("vínculo visível em Despesas", linked.some((e) => e.payrollSheetId === sheets[adminTeam.id]) && linked.some((e) => e.payrollSheetId === sheets[other.id]));
  const augMap = (await ast.req(`/api/expenses/map?year=${year}&month=8`)).data as unknown as MapRes;
  ok("mapa de Agosto conta cada pagamento uma vez", Math.round(augMap.map.totals.net * 100) === Math.round((expectedNet[adminTeam.id] + expectedNet[other.id]) * 100));
  const prev = await prisma.actionLog.findMany({ where: { error: { contains: "baseSalary" } } });
  ok("valores salariais fora dos registos técnicos", prev.length === 0);

  // ————— 7. acessos —————
  console.log("\n7 Acessos por perfil (pedidos directos à API e exportações)");
  const sid = sheets[teams[0].id];
  // Gestor Financeiro: consulta de pessoal (menu «Gestão de Pessoal»), sem criar, alterar ou validar
  ok("Gestor Financeiro: consulta folhas, exportação e fichas", (await fin.req("/api/payroll")).status === 200 && (await fin.req(`/api/payroll/${sid}`)).status === 200 && (await fin.req(`/api/payroll/${sid}/export`)).status === 200 && (await fin.req("/api/staff/workers")).status === 200);
  ok("Gestor Financeiro: não cria folhas nem trabalhadores", (await fin.req("/api/payroll", { method: "POST", json: { year, month: 9, teamId: teams[0].id } })).status === 403 && (await fin.req("/api/staff/workers", { method: "POST", json: { name: "Fictício" } })).status === 403);
  for (const [label, c] of [["morador", mor], ["Portaria", por]] as const) {
    ok(`${label}: sem folhas salariais`, (await c.req("/api/payroll")).status === 403 && (await c.req(`/api/payroll/${sid}`)).status === 403);
    ok(`${label}: sem exportação da folha`, (await c.req(`/api/payroll/${sid}/export`)).status === 403);
    ok(`${label}: sem fichas de trabalhadores`, (await c.req("/api/staff/workers")).status === 403);
    ok(`${label}: não cria folhas`, (await c.req("/api/payroll", { method: "POST", json: { year, month: 9, teamId: teams[0].id } })).status === 403);
  }
  for (const [label, c] of [["morador", mor], ["Portaria", por]] as const) {
    ok(`${label}: sem mapas nem exportação CSV`, (await c.req("/api/expenses/map?year=2026&month=2")).status === 403 && (await c.req("/api/expenses/quarter?year=2026&quarter=1&format=csv")).status === 403);
    const s = await c.state();
    ok(`${label}: estado sem despesas nem famílias`, (s.expenses as unknown[]).length === 0 && (s.expenseClasses as unknown[]).length === 0);
    ok(`${label}: não lança despesas`, (await c.action("addExpense", { date: "2026-02-01", category: "Limpeza", description: "x", amount: 1 })).status === 403);
  }
  ok("anónimo: 401 em mapas, folhas e exportações", (await anon.req("/api/expenses/map?year=2026&month=2&format=csv")).status === 401 && (await anon.req(`/api/payroll/${sid}/export`)).status === 401 && (await anon.req("/api/staff/workers")).status === 401);
  ok("exportação CSV do mapa (colaboradora)", ((await ast.req("/api/expenses/map?year=2026&month=2&format=csv")).headers.get("content-type") ?? "").includes("text/csv"));
  const sa = await ast.state();
  ok("colaboradora: sem quotas, pagamentos e moradores no estado", (sa.quotas as unknown[]).length === 0 && (sa.payments as unknown[]).length === 0 && (sa.residents as unknown[]).length === 0);
  ok("colaboradora: sem auditoria, utilizadores e orçamento", (await ast.req("/api/audit")).status === 403 && (await ast.req("/api/users")).status === 403 && (await ast.req("/api/budget?year=2026")).status === 403);
  const pend = await add({ date: "2026-03-05", supplierKind: "ocasional", supplierName: "Pendente", description: `Pendente ${tag}`, familyId: "xc_jardinagem", subfamilyId: "xc_jardinagem_servicos", amount: 10, competence: "2026-03" });
  const pid = ((pend.data.state as { expenses: Exp[] }).expenses ?? []).find((e) => e.description === `Pendente ${tag}`)?.id;
  ok("colaboradora não aprova nem paga despesas (API)", (await ast.action("approveExpense", pid)).status === 403 && (await ast.action("payExpense", pid, { date: "2026-03-06", amount: 10 })).status === 403);
  ok("Gestor aprova", (await ges.action("approveExpense", pid)).status === 200);
  ok("colaboradora não altera a lista de famílias", (await ast.action("saveExpenseClass", { name: "X" })).status === 403);
  ok("Administrador completa a lista de famílias", (await adm.action("saveExpenseClass", { name: `Subfamília ${tag}`, parentId: "xc_piscina" })).status === 200);

  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  if (counts.fail) process.exit(1);
}
main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
