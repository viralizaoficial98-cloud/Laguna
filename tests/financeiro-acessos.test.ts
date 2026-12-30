/**
 * Gestor Financeiro sem Quotas, Pagamentos, Registar pagamento presencial, Comprovativos e Conta corrente —
 * por URL directa e por API — com REGISTOS EXISTENTES da base de ENSAIO (a recusa deve-se à permissão:
 * os mesmos pedidos são aceites para o Gestor/Administrador). Mantém Dashboard, Gestão Financeira autorizada
 * e consulta de Gestão de Pessoal.
 *
 *   BASE_URL=http://localhost:3100 DATABASE_URL=…/laguna_test npm run test:financeiro
 */
import "dotenv/config";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { canAccess, navForRole } from "@/config/navigation";
import { can } from "@/config/permissions";
import { BASE, Client, activate, counts, ok, pw } from "./helpers";
import { quotaReceiptsInYear, type FinanceAggregates } from "@/domain/finance-summary";
import { currentQuarter, todayISO } from "@/lib/utils";
import { loadState } from "@/server/state";
import { accountFor } from "@/domain/engine";

const isoDate = (d: Date | string) => (typeof d === "string" ? d.slice(0, 10) : d.toISOString().slice(0, 10));

type P = { id: string; quotaId: string; apartmentId: string; reference: string; residentId?: string; proof?: unknown; receiptNumber?: string; reviewedBy?: string; note?: string; amount: number; validatedAmount?: number; status: string; paidAt: string };
const MODULES = ["/painel/quotas", "/painel/pagamentos", "/painel/pagamento-presencial", "/painel/comprovativos", "/painel/conta-corrente"];
const key = () => Math.random().toString(36).slice(2, 14);

async function main() {
  console.log(`Servidor: ${BASE}\n`);
  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    ok(`login — ${u.role}`, (await C[u.role].login(u.email, p)).status === 200);
  }
  const [adm, ges, fin, mor] = (["administrador", "gestor", "financeiro", "morador"] as const).map((r) => C[r]);

  // registos existentes na base de ensaio
  const quota = await prisma.quota.findFirstOrThrow({ where: { status: { in: ["em_atraso", "pendente", "parcial"] } }, orderBy: { id: "asc" } });
  const pending = await prisma.payment.findFirst({ where: { status: "em_analise" }, orderBy: { submittedAt: "desc" } });
  const approved = await prisma.payment.findFirstOrThrow({ where: { status: "aprovado", receiptNumber: { not: null } }, orderBy: { submittedAt: "desc" } });
  const proofFile = await prisma.storedFile.findFirst({ where: { category: "proof" } });
  const charge = await prisma.charge.findFirst({ where: { status: { in: ["confirmado", "proposto"] } } });
  ok("base de ensaio com quotas, pagamentos validados e comprovativos", !!quota && !!approved && !!proofFile, `pendente=${!!pending} encargo=${!!charge}`);

  // ————— 1. Permissões e URL directa —————
  console.log("\n1 Permissões e páginas (URL directa)");
  for (const p of ["quotas.manage", "payments.review", "payments.register", "receipts.issue", "accounts.view"] as const) {
    ok(`Gestor Financeiro sem ${p}; Administrador e Gestor mantêm`, !can("financeiro", p) && can("administrador", p) && can("gestor", p));
  }
  for (const m of MODULES) {
    ok(`${m}: recusada ao Gestor Financeiro; aberta ao Gestor${m === "/painel/comprovativos" ? " e ao morador" : " e ao Administrador"}`, !canAccess("financeiro", m) && canAccess("gestor", m) && (m === "/painel/comprovativos" ? canAccess("morador", m) : canAccess("administrador", m)));
    ok(`${m}?…: parâmetros e sub-rotas também recusados`, !canAccess("financeiro", `${m}/x`));
  }
  ok("morador mantém Minhas quotas e Meus pagamentos", canAccess("morador", "/painel/minhas-quotas") && canAccess("morador", "/painel/meus-pagamentos"));
  for (const m of ["/painel", "/painel/receitas", "/painel/despesas", "/painel/despesas/mapas", "/painel/despesas/familias", "/painel/fornecedores", "/painel/orcamento", "/painel/relatorios", "/painel/pessoal/trabalhadores", "/painel/pessoal/folhas"]) {
    ok(`${m}: aberta ao Gestor Financeiro`, canAccess("financeiro", m));
  }
  ok("menu do Gestor Financeiro sem os cinco módulos", navForRole("financeiro").every((g) => g.items.every((i) => !MODULES.includes(i.href))));

  // ————— 2. API: acções recusadas antes de ler/alterar —————
  console.log("\n2 Acções (registo, validação, emissão, configuração)");
  const before = { quota: await prisma.quota.findUniqueOrThrow({ where: { id: quota.id } }), payments: await prisma.payment.count(), pend: pending ? await prisma.payment.findUniqueOrThrow({ where: { id: pending.id } }) : null };
  const logsBefore = await prisma.actionLog.count({ where: { userId: "usr_saraiva" } });
  const reg = await fin.action("registerPayment", { quotaId: quota.id, apartmentId: quota.apartmentId, amount: 1000, method: "numerario", paidAt: "2026-12-01", validate: true, clientKey: key() });
  ok("registar pagamento presencial: 403", reg.status === 403, `${reg.status} ${JSON.stringify(reg.data.error)}`);
  if (pending) ok("validar comprovativo existente: 403", (await fin.action("reviewPayment", pending.id, "aprovado")).status === 403);
  if (pending) ok("rejeitar comprovativo existente: 403", (await fin.action("reviewPayment", pending.id, "rejeitado", { note: "x" })).status === 403);
  ok("emitir quotas: 403", (await fin.action("emitQuotas", quota.period)).status === 403);
  ok("alterar valores das quotas (configuração): 403", (await fin.action("updateSettings", { quotaByTypology: { T2: 1, Duplex: 1 } })).status === 403);
  // encargo da conta corrente: usa um existente ou cria um pela via normal (Gestor propõe, Administrador confirma)
  let chargeId = charge?.id;
  if (!chargeId) {
    const desc = `Encargo de ensaio ${key()}`;
    await ges.action("proposeCharge", { apartmentId: quota.apartmentId, description: desc, justification: "Teste de permissões (dados de ensaio)", amount: 1000 });
    chargeId = (await prisma.charge.findFirstOrThrow({ where: { description: desc } })).id;
    await adm.action("decideCharge", chargeId, "confirmado");
  }
  const payCharge = await fin.action("decideCharge", chargeId, "pago");
  ok("registar pagamento de encargo (conta corrente): 403", payCharge.status === 403, `${payCharge.status}`);
  ok("encargo inalterado após a recusa", (await prisma.charge.findUniqueOrThrow({ where: { id: chargeId } })).status !== "pago");
  const after = { quota: await prisma.quota.findUniqueOrThrow({ where: { id: quota.id } }), payments: await prisma.payment.count(), pend: pending ? await prisma.payment.findUniqueOrThrow({ where: { id: pending.id } }) : null };
  ok("registos inalterados (quota, n.º de pagamentos, comprovativo em análise)", after.quota.paidAmount.toString() === before.quota.paidAmount.toString() && after.quota.status === before.quota.status && after.payments === before.payments && after.pend?.status === before.pend?.status);
  const refused = await prisma.actionLog.findMany({ where: { userId: "usr_saraiva", at: { gte: new Date(Date.now() - 120_000) } }, orderBy: { at: "desc" }, take: 10 });
  ok("recusas registadas sem transacção (duração 0, 0 alterações)", refused.filter((l) => ["registerPayment", "reviewPayment", "emitQuotas", "updateSettings", "decideCharge"].includes(l.action)).every((l) => !l.ok && l.changes === 0 && l.durationMs === 0) && (await prisma.actionLog.count({ where: { userId: "usr_saraiva" } })) > logsBefore);

  // ————— 3. API: recibos, lembretes, emissão, comprovativos —————
  console.log("\n3 Recibos, lembretes, emissão de quotas e comprovativos");
  ok("recibo (consulta): 403", (await fin.req(`/api/receipts/${approved.id}`)).status === 403);
  ok("recibo de pagamento inexistente: 403 (não revela se existe)", (await fin.req("/api/receipts/pay_inexistente")).status === 403);
  ok("recibo (emissão): 403", (await fin.req(`/api/receipts/${approved.id}`, { method: "POST", json: { signatureId: null } })).status === 403);
  ok("imagem da assinatura do recibo: 403", (await fin.req(`/api/receipts/${approved.id}/signature`)).status === 403);
  ok("assinaturas disponíveis para recibos: 403", (await fin.req("/api/signatures/available?use=receipts")).status === 403);
  ok("lembretes (consulta): 403", (await fin.req("/api/reminders")).status === 403);
  ok("lembretes (envio, quota existente): 403", (await fin.req("/api/reminders", { method: "POST", json: { quotaId: quota.id, clientKey: key() } })).status === 403);
  ok("emissão automática de quotas (estado): 403", (await fin.req("/api/quotas/emission")).status === 403);
  ok("emissão automática de quotas (alteração): 403", (await fin.req("/api/quotas/emission", { method: "POST", json: { enabled: false } })).status === 403);
  if (proofFile) ok("ficheiro de comprovativo existente: 403", (await fin.req(`/api/files/${proofFile.id}`)).status === 403);
  // os mesmos pedidos são aceites para quem tem a permissão (a recusa deve-se ao perfil)
  ok("Gestor: recibo, lembretes, emissão e comprovativo continuam acessíveis", (await ges.req(`/api/receipts/${approved.id}`)).status === 200 && (await ges.req("/api/reminders")).status === 200 && (await ges.req("/api/quotas/emission")).status === 200 && (!proofFile || (await ges.req(`/api/files/${proofFile.id}`)).status === 200));
  ok("Gestor liquida o mesmo encargo (a recusa deve-se ao perfil)", (await ges.action("decideCharge", chargeId, "pago")).status === 200 && (await prisma.charge.findUniqueOrThrow({ where: { id: chargeId } })).status === "pago");
  ok("Administrador: recibo, emissão e comprovativo continuam acessíveis", (await adm.req(`/api/receipts/${approved.id}`)).status === 200 && (await adm.req("/api/quotas/emission")).status === 200 && (!proofFile || (await adm.req(`/api/files/${proofFile.id}`)).status === 200));
  const morApt = (await prisma.user.findUniqueOrThrow({ where: { email: "manuel.muenho@residenciallaguna.ao" } })).apartmentId;
  const ownPaid = await prisma.payment.findFirst({ where: { apartmentId: morApt ?? "", status: "aprovado", receiptNumber: { not: null } } });
  if (ownPaid) ok("morador continua a abrir o seu recibo", (await mor.req(`/api/receipts/${ownPaid.id}`)).status === 200);

  // ————— 4. Estado: só totais agrupados (resposta real de /api/state) —————
  console.log("\n4 Estado partilhado (Dashboard, Receitas, Relatórios) — resposta real de /api/state");
  const rawRes = await fetch(`${BASE}/api/state`, { headers: { cookie: fin.cookie } });
  const rawText = await rawRes.text();
  const sf = (JSON.parse(rawText) as { state: Record<string, unknown> }).state;
  const fs = sf.financeSummary as FinanceAggregates;
  ok("sem linhas individuais de quotas, pagamentos ou encargos", (sf.quotas as unknown[]).length === 0 && (sf.payments as unknown[]).length === 0 && (sf.charges as unknown[]).length === 0);
  ok("totais agrupados presentes (quotas, pagamentos, fracções com dívida)", !!fs && fs.quotaGroups.length > 0 && fs.paymentGroups.length > 0 && typeof fs.arrears === "object");
  const keysOf = (o: unknown): string[] => (Array.isArray(o) ? o.flatMap(keysOf) : o && typeof o === "object" ? Object.entries(o).flatMap(([k, v]) => [k, ...keysOf(v)]) : []);
  const allowedQ = ["period", "year", "block", "aptTypology", "typology", "status", "due", "settled", "count", "amountCents", "paidCents", "remainingCents"];
  const allowedP = ["period", "block", "aptTypology", "status", "method", "paidYear", "count", "amountCents", "validatedCents"];
  ok("grupos só com campos de agrupamento e totais (sem identificadores)", keysOf(fs.quotaGroups).every((k) => allowedQ.includes(k)) && keysOf(fs.paymentGroups).every((k) => allowedP.includes(k)), [...new Set(keysOf(fs.quotaGroups)), ...new Set(keysOf(fs.paymentGroups))].join(","));
  const dbQuotas = await prisma.quota.findMany();
  const dbPayments = await prisma.payment.findMany();
  const dbCharges = await prisma.charge.findMany();
  const moves = await prisma.moveOut.findMany();
  // nenhum identificador de quota/pagamento, referência ou n.º de recibo aparece em toda a resposta (incluindo a
  // desocupação); encargos só os dos processos de desocupação (consulta financeira do processo)
  const moveApts = new Set(moves.map((m) => m.apartmentId));
  const leaked = [...dbQuotas.map((q) => q.id), ...dbPayments.flatMap((p) => [p.id, p.reference, p.receiptNumber]), ...dbCharges.filter((c) => !moveApts.has(c.apartmentId)).map((c) => c.id)].filter((x): x is string => !!x && x.length > 5 && rawText.includes(x));
  ok("nenhum identificador, referência ou recibo de origem na resposta", leaked.length === 0, leaked.slice(0, 3).join(", "));
  const singles = fs.quotaGroups.filter((g) => g.count === 1).length;
  ok("grupos em número inferior aos registos", fs.quotaGroups.length < dbQuotas.length / 2 && fs.paymentGroups.length < dbPayments.length, `${singles} grupos com uma quota · `+ `${fs.quotaGroups.length} grupos/${dbQuotas.length} quotas · ${fs.paymentGroups.length}/${dbPayments.length}`);
  // conferência com os registos de origem
  const cents = (v: unknown) => Math.round(Number(v) * 100);
  const sumG = <T,>(xs: T[], f: (x: T) => number) => xs.reduce((a, x) => a + f(x), 0);
  ok("quotas: n.º, emitido, cobrado e por cobrar iguais à base", sumG(fs.quotaGroups, (g) => g.count) === dbQuotas.length && sumG(fs.quotaGroups, (g) => g.amountCents) === sumG(dbQuotas, (q) => cents(q.amount)) && sumG(fs.quotaGroups, (g) => g.paidCents) === sumG(dbQuotas, (q) => cents(q.paidAmount)) && sumG(fs.quotaGroups, (g) => g.remainingCents) === sumG(dbQuotas, (q) => Math.max(0, cents(q.amount) - cents(q.paidAmount))));
  const statuses = [...new Set(dbQuotas.map((q) => q.status))];
  ok(`quotas por estado iguais à base (${statuses.length} estados)`, statuses.every((st) => sumG(fs.quotaGroups.filter((g) => g.status === st), (g) => g.count) === dbQuotas.filter((q) => q.status === st).length && sumG(fs.quotaGroups.filter((g) => g.status === st), (g) => g.amountCents) === sumG(dbQuotas.filter((q) => q.status === st), (q) => cents(q.amount))));
  const aptBlock = new Map((await prisma.apartment.findMany()).map((a) => [a.id, a.block]));
  const blocksInDb = [...new Set(dbQuotas.map((q) => aptBlock.get(q.apartmentId)))];
  ok(`quotas por bloco iguais à base (${blocksInDb.length} blocos)`, blocksInDb.every((b) => sumG(fs.quotaGroups.filter((g) => g.block === b), (g) => g.amountCents) === sumG(dbQuotas.filter((q) => aptBlock.get(q.apartmentId) === b), (q) => cents(q.amount))));
  const periods = [...new Set(dbQuotas.map((q) => q.period))];
  ok(`quotas por trimestre iguais à base (${periods.length} trimestres)`, periods.every((pp) => sumG(fs.quotaGroups.filter((g) => g.period === pp), (g) => g.paidCents) === sumG(dbQuotas.filter((q) => q.period === pp), (q) => cents(q.paidAmount))));
  const pStatuses = [...new Set(dbPayments.map((p) => p.status))];
  ok("pagamentos por estado e método iguais à base", pStatuses.every((st) => ["transferencia", "multicaixa", "deposito", "numerario"].every((m) => { const g = fs.paymentGroups.filter((x) => x.status === st && x.method === m); const r = dbPayments.filter((x) => x.status === st && x.method === m); return sumG(g, (x) => x.count) === r.length && sumG(g, (x) => x.amountCents) === sumG(r, (x) => cents(x.amount)); })));
  const yr = Number(currentQuarter().slice(0, 4));
  const yearOf = (dt: Date) => Number(dt.toISOString().slice(0, 4));
  ok("Receitas: quotas recebidas no ano iguais à base", cents(quotaReceiptsInYear(fs.paymentGroups, yr)) === sumG(dbPayments.filter((p) => p.status === "aprovado" && yearOf(p.paidAt) === yr), (p) => cents(p.validatedAmount ?? p.amount)));
  const today = todayISO();
  const overdueApts = new Set(dbQuotas.filter((q) => Math.max(0, cents(q.amount) - cents(q.paidAmount)) > 0 && isoDate(q.dueDate) < today && q.status !== "em_analise").map((q) => q.apartmentId)).size;
  ok(`fracções com dívida vencida iguais à base (${overdueApts})`, (fs.arrears["|||"] ?? 0) === overdueApts);
  // desocupação: consulta financeira de cada processo
  const accs = sf.moveOutAccounts as Record<string, { quotasTotal: number; paidTotal: number; confirmedDebt: number; charges: number; chargeList: { apartmentId: string }[] }>;
  const full = await prisma.$transaction((tx) => loadState(tx));
  ok(`desocupação: conta corrente de cada processo igual à calculada sobre os registos (${moves.length})`, moves.length > 0 && full.moveOuts.every((m) => { const a = accs?.[m.id]; const e = accountFor(full, m); return !!a && a.quotasTotal === e.quotasTotal && a.paidTotal === e.paidTotal && a.confirmedDebt === e.confirmedDebt && a.charges === e.charges; }));
  ok("desocupação: encargos só das fracções em processo", Object.entries(accs).every(([id, a]) => a.chargeList.every((c) => c.apartmentId === moves.find((m) => m.id === id)?.apartmentId)));
  const modNotif = (sf.notifications as { href?: string }[]).filter((n) => n.href && MODULES.some((m) => n.href === m || n.href!.startsWith(m + "?") || n.href!.startsWith(m + "/")));
  ok("sem notificações dos cinco módulos", modNotif.length === 0);
  const sg = await ges.state();
  ok("Gestor continua a receber os registos completos", (sg.quotas as unknown[]).length === dbQuotas.length && (sg.payments as unknown[]).length === dbPayments.length && !sg.financeSummary);
  const sa = await adm.state();
  ok("Administrador continua a receber os registos completos", (sa.payments as unknown as P[]).length === dbPayments.length && (sa.payments as unknown as P[]).some((p) => !!p.reference) && !sa.financeSummary);
  console.log(`  resposta: ${Math.round(rawText.length / 1024)} KB · ${fs.quotaGroups.length} grupos de quotas · ${fs.paymentGroups.length} grupos de pagamentos · ${Object.keys(fs.arrears).length} âmbitos de dívida`);

  // ————— 5. Módulos autorizados —————
  console.log("\n5 Módulos autorizados do Gestor Financeiro");
  ok("Receitas (outras receitas)", (await fin.req(`/api/revenues?year=${yr}`)).status === 200);
  ok("Orçamento e execução", (await fin.req(`/api/budget?year=${yr}`)).status === 200 && (await fin.req(`/api/budget/summary?year=${yr}`)).status === 200);
  ok("Mapas de despesas e exportação CSV", (await fin.req(`/api/expenses/map?year=${yr}&month=1`)).status === 200 && ((await fin.req(`/api/expenses/quarter?year=${yr}&quarter=1&format=csv`)).headers.get("content-type") ?? "").includes("text/csv"));
  ok("Gestão de Pessoal (consulta)", (await fin.req("/api/staff/workers")).status === 200 && (await fin.req("/api/payroll")).status === 200);
  ok("Despesas: lança e consulta (estado)", ((sf.expenses as unknown[]) ?? []).length > 0 || (await prisma.expense.count()) === 0);
  ok("reservas: validação de pagamentos de reservas mantém-se (fora dos cinco módulos)", can("financeiro", "reservations.validate"));

  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  process.exit(counts.fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
