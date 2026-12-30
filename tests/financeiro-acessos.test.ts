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

type Q = { id: string; apartmentId: string; block?: string; amount: number; paidAmount: number; status: string; period: string; description: string };
type P = { id: string; quotaId: string; apartmentId: string; reference: string; residentId?: string; proof?: unknown; receiptNumber?: string; reviewedBy?: string; note?: string; amount: number; validatedAmount?: number; status: string; paidAt: string };
const MODULES = ["/painel/quotas", "/painel/pagamentos", "/painel/pagamento-presencial", "/painel/comprovativos", "/painel/conta-corrente"];
const key = () => Math.random().toString(36).slice(2, 14);
const round = (n: number) => Math.round(n * 100) / 100;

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

  // ————— 4. Estado: só valores agregáveis —————
  console.log("\n4 Estado partilhado (Dashboard, Receitas, Relatórios)");
  const sf = await fin.state();
  const fq = sf.quotas as unknown as Q[];
  const fp = sf.payments as unknown as P[];
  const dbQuotas = await prisma.quota.findMany();
  const dbPayments = await prisma.payment.findMany();
  const realQ = new Set(dbQuotas.map((q) => q.id));
  const realP = new Set(dbPayments.map((p) => p.id));
  const realApt = new Set(dbQuotas.map((q) => q.apartmentId));
  ok("sem identificadores reais de quotas, pagamentos ou fracções", fq.every((q) => !realQ.has(q.id) && !realApt.has(q.apartmentId)) && fp.every((p) => !realP.has(p.id) && !realApt.has(p.apartmentId)));
  ok("sem referência, comprovativo, morador, recibo, notas nem validador", fp.every((p) => !p.reference && !p.proof && !p.residentId && !p.receiptNumber && !p.note && !p.reviewedBy) && fq.every((q) => !q.description));
  ok("valores agregados idênticos à base (emitido, cobrado, n.º)", fq.length === dbQuotas.length && round(fq.reduce((a, q) => a + q.amount, 0)) === round(dbQuotas.reduce((a, q) => a + Number(q.amount), 0)) && round(fq.reduce((a, q) => a + q.paidAmount, 0)) === round(dbQuotas.reduce((a, q) => a + Number(q.paidAmount), 0)));
  const blk = dbQuotas.length ? (await prisma.apartment.findUniqueOrThrow({ where: { id: dbQuotas[0].apartmentId } })).block : "";
  const aptBlock = new Map((await prisma.apartment.findMany()).map((a) => [a.id, a.block]));
  ok(`filtro por bloco mantém-se (bloco ${blk})`, round(fq.filter((q) => q.block === blk).reduce((a, q) => a + q.amount, 0)) === round(dbQuotas.filter((q) => aptBlock.get(q.apartmentId) === blk).reduce((a, q) => a + Number(q.amount), 0)));
  const yr = new Date().getFullYear();
  ok("Receitas: quotas recebidas no ano iguais à base", round(fp.filter((p) => p.status === "aprovado" && p.paidAt.startsWith(String(yr))).reduce((a, p) => a + (p.validatedAmount ?? p.amount), 0)) === round(dbPayments.filter((p) => p.status === "aprovado" && p.paidAt.toISOString().startsWith(String(yr))).reduce((a, p) => a + Number(p.validatedAmount ?? p.amount), 0)));
  ok("pagamentos ligados às quotas (indicadores por estado)", fp.every((p) => fq.some((q) => q.id === p.quotaId)));
  const modNotif = (sf.notifications as { href?: string }[]).filter((n) => n.href && MODULES.some((m) => n.href === m || n.href!.startsWith(m + "?") || n.href!.startsWith(m + "/")));
  ok("sem notificações dos cinco módulos", modNotif.length === 0);
  const sg = await ges.state();
  ok("Gestor continua a receber os registos completos", (sg.quotas as unknown as Q[]).some((q) => realQ.has(q.id)) && (sg.payments as unknown as P[]).some((p) => realP.has(p.id) && realApt.has(p.apartmentId)));
  const sa = await adm.state();
  ok("Administrador continua a receber os registos completos", (sa.payments as unknown as P[]).length === dbPayments.length && (sa.payments as unknown as P[]).some((p) => !!p.reference));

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
