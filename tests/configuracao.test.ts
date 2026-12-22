/**
 * Painel de configuração — testes de integração (dados FICTÍCIOS).
 * Corre numa base VAZIA (só as contas da gestão) e numa base POVOADA (cadastro actual + movimentos):
 *
 *   BASE_URL=http://localhost:3200 DATABASE_URL=…/laguna_cfg npm run test:configuracao     # base vazia
 *   BASE_URL=http://localhost:3100 DATABASE_URL=…/laguna_test npm run test:configuracao    # base povoada
 *
 * Cobre: perfil Administrador de Configuração (criação na Gestão de Utilizadores, painel, recusas financeiras
 * incluindo API directa), cadastro de blocos e fracções (duplicados, vínculos, histórico), aprovação de um
 * pedido de acesso com uma fracção do novo cadastro e conteúdo do site (rascunho → pré-visualização → publicação).
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { BASE, Client, PNG, activate, counts, ok, pw } from "./helpers";

const tag = Date.now().toString(36);
const key = () => randomBytes(10).toString("hex");
type St = Record<string, unknown[]>;
/** Estado do morador: só o seu cadastro e a sua fracção com dados pessoais (as restantes vêm anonimizadas). */
let aptIdRef = "";
const onlyOwn = (st: St) => {
  const res = st.residents as { apartmentId: string }[];
  const apts = st.apartments as { id: string; residentId?: string; ownerName?: string }[];
  const quotas = st.quotas as { apartmentId: string }[];
  return res.length > 0 && res.every((r) => r.apartmentId === aptIdRef) && apts.every((a) => a.id === aptIdRef || (!a.residentId && !a.ownerName)) && quotas.every((q) => q.apartmentId === aptIdRef);
};

/** Remove a fracção, o bloco, o morador, as contas e o pedido de acesso criados por este ensaio (apenas dados fictícios). */
async function cleanup(aptId: string, code: string, emails: string[]) {
  const users = await prisma.user.findMany({ where: { email: { in: emails } }, select: { id: true } });
  const ids = users.map((u) => u.id);
  await prisma.authSession.deleteMany({ where: { userId: { in: ids } } });
  await prisma.authToken.deleteMany({ where: { userId: { in: ids } } });
  await prisma.user.deleteMany({ where: { id: { in: ids } } });
  await prisma.accessRequest.deleteMany({ where: { email: { in: emails } } });
  await prisma.occupancy.deleteMany({ where: { apartmentId: aptId } });
  await prisma.payment.deleteMany({ where: { apartmentId: aptId } });
  await prisma.quota.deleteMany({ where: { apartmentId: aptId } });
  await prisma.activeHolderSlot.deleteMany({ where: { apartmentId: aptId } });
  await prisma.fractionHolder.deleteMany({ where: { apartmentId: aptId } });
  await prisma.resident.deleteMany({ where: { apartmentId: aptId } });
  await prisma.apartment.deleteMany({ where: { id: aptId } });
  await prisma.block.deleteMany({ where: { code } });
  const { bumpVersion } = await import("@/server/state");
  await prisma.$transaction((tx) => bumpVersion(tx));
  console.log("(limpeza dos registos fictícios do ensaio concluída)");
}

async function main() {
  console.log(`Servidor: ${BASE}\n`);
  const empty = (await prisma.apartment.count()) === 0;
  console.log(empty ? "Base VAZIA (entrada em funcionamento)" : `Base POVOADA (${await prisma.apartment.count()} fracções)`);

  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    ok(`login — ${u.role}`, (await C[u.role].login(u.email, p)).status === 200);
  }
  const [adm, ges, fin, mor, por] = (["administrador", "gestor", "financeiro", "morador", "porteiro"] as const).map((r) => C[r]);
  const anon = () => new Client("anon");

  // ————— 1. Perfil Administrador de Configuração —————
  console.log("\n1 Perfil Administrador de Configuração");
  const cfgEmail = `configuracao.${tag}@exemplo.test`;
  ok("morador não cria contas", (await mor.req("/api/users", { method: "POST", json: { name: "Conta Fictícia", email: `x.${tag}@exemplo.test`, role: "configurador" } })).status === 403);
  const created = await ges.req("/api/users", { method: "POST", json: { name: "Configurador Fictício", email: cfgEmail, role: "configurador" } });
  ok("Gestor (autorizado a gerir perfis) cria a conta de Administrador de Configuração", created.status === 201, created.text);
  const cfgUser = await prisma.user.findUnique({ where: { email: cfgEmail } });
  ok("conta criada sem palavra-passe, pendente de activação", cfgUser?.role === "configurador" && !cfgUser.passwordHash && cfgUser.status === "pendente_activacao");
  const cfgPw = pw();
  ok("activação pela ligação de utilização única", await activate(cfgEmail, cfgPw));
  const cfg = new Client("configurador");
  ok("Administrador de Configuração inicia sessão", (await cfg.login(cfgEmail, cfgPw)).status === 200);
  const me = await cfg.req("/api/auth/me");
  ok("sessão com o perfil configurador", (me.data.session as { role?: string } | undefined)?.role === "configurador" || (me.data.user as { role?: string } | undefined)?.role === "configurador", me.text.slice(0, 200));

  const st = await cfg.state();
  ok("vê o cadastro (blocos, fracções, moradores)", Array.isArray(st.blocks) && Array.isArray(st.apartments) && Array.isArray(st.residents));
  ok("não recebe dados financeiros (quotas, pagamentos, despesas, encargos, fornecedores)", ["quotas", "payments", "expenses", "charges", "suppliers", "expenseClasses"].every((k) => (st[k] as unknown[]).length === 0));

  // operações e ecrãs financeiros — recusados também por API directa
  const denied = async (label: string, p: Promise<{ status: number; text: string }>) => {
    const r = await p;
    ok(`recusado: ${label}`, [401, 403].includes(r.status), `${r.status} ${r.text.slice(0, 160)}`);
  };
  await denied("emitir quotas", cfg.action("emitQuotas", "2027-T1"));
  await denied("registar pagamento", cfg.action("registerPayment", { quotaId: "quo_ficticia", amount: 1000, method: "numerario", paidAt: "2026-12-22" }));
  await denied("lançar despesa", cfg.action("addExpense", { date: "2026-12-22", category: "Administração", description: "Despesa fictícia", amount: 1000 }));
  await denied("emissão de quotas (API)", cfg.req("/api/quotas/emission"));
  await denied("recibo (API)", cfg.req("/api/receipts/pay_inexistente"));
  await denied("despesas — mapa mensal (API)", cfg.req("/api/expenses/map?month=2026-12"));
  await denied("receitas (API)", cfg.req("/api/revenues"));
  await denied("orçamento (API)", cfg.req("/api/budget"));
  await denied("folhas salariais (API)", cfg.req("/api/payroll"));
  await denied("trabalhadores (API)", cfg.req("/api/staff/workers"));
  await denied("assinaturas (API)", cfg.req("/api/signatures/available?use=receipts"));
  await denied("pedidos de acesso — lista (API)", cfg.req("/api/access-requests"));
  await denied("gestão de utilizadores — criar conta (API)", cfg.req("/api/users", { method: "POST", json: { name: "Outra Conta", email: `y.${tag}@exemplo.test`, role: "gestor" } }));
  await denied("gestão de utilizadores — lista (API)", cfg.req("/api/users"));
  await denied("auditoria (API)", cfg.req("/api/audit"));

  // ————— 2. Blocos e fracções —————
  console.log("\n2 Blocos e fracções");
  const code = (await prisma.block.findUnique({ where: { code: "11" } })) ? randomBytes(2).toString("hex").toUpperCase().replace(/^0+/, "Z").slice(0, 4) : "11";
  const blk = await cfg.action("saveBlock", { id: `blk_${code}`, code, name: `Bloco ${code}`, description: "Bloco fictício de teste", active: true });
  ok(`regista o Bloco ${code} sem alterações de código`, blk.status === 200, blk.text);
  ok("bloco persistido na base de dados", !!(await prisma.block.findUnique({ where: { code } })));
  const dupBlk = await cfg.action("saveBlock", { id: `blk_${code}_dup`, code: code.toLowerCase(), name: "Duplicado", active: true });
  ok("código de bloco duplicado recusado (sem distinguir maiúsculas)", dupBlk.status === 422 && /Já existe um bloco/.test(String(dupBlk.data.error)), dupBlk.text);
  ok("código de bloco inválido recusado", (await cfg.action("saveBlock", { id: "blk_bad", code: "B 1!", active: true })).status === 422);
  ok("perfil sem permissão não regista blocos (financeiro)", (await fin.action("saveBlock", { id: "blk_ZZZ9", code: "ZZZ9", active: true })).status === 403);
  ok("perfil sem permissão não regista blocos (morador)", (await mor.action("saveBlock", { id: "blk_ZZZ8", code: "ZZZ8", active: true })).status === 403);

  const aptId = `apt_${code}_301`;
  aptIdRef = aptId;
  const mk = (extra: Record<string, unknown> = {}) => cfg.action("saveApartment", { id: aptId, block: code, number: "301", floor: 3, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "", ...extra });
  const a1 = await mk();
  ok(`cria a fracção Bloco ${code} · 301`, a1.status === 200, a1.text);
  const dupApt = await cfg.action("saveApartment", { id: `apt_${code}_301_b`, block: code, number: "301", floor: 3, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" });
  ok("fracção duplicada (bloco + número) recusada no servidor", dupApt.status === 422 && /Já existe a fracção/.test(String(dupApt.data.error)), dupApt.text);
  ok("fracção num bloco inexistente recusada", (await cfg.action("saveApartment", { id: "apt_QQ9_1", block: "QQ9", number: "1", floor: 0, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" })).status === 422);
  ok("contagem de fracções do bloco", (await cfg.state()).apartments.filter((a: { block: string }) => a.block === code).length === 1);
  ok("o código de um bloco com fracções não pode ser alterado", (await cfg.action("saveBlock", { id: `blk_${code}`, code: code.length < 4 ? `${code}X` : `${code.slice(0, 3)}${code.endsWith("Q") ? "R" : "Q"}`, active: true })).status === 422);
  ok("um bloco com fracções não pode ser eliminado", (await cfg.action("deleteBlock", `blk_${code}`)).status === 422);
  const blk2 = `${code}`.length < 4 ? `${code}B` : "Y" + code.slice(1);
  await cfg.action("saveBlock", { id: `blk_${blk2}`, code: blk2, active: true });
  ok("bloco sem fracções pode ser desactivado", (await cfg.action("saveBlock", { id: `blk_${blk2}`, code: blk2, active: false })).status === 200);
  ok("bloco desactivado não recebe novas fracções", (await cfg.action("saveApartment", { id: `apt_${blk2}_1`, block: blk2, number: "1", floor: 0, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" })).status === 422);
  ok("bloco sem fracções pode ser eliminado", (await cfg.action("deleteBlock", `blk_${blk2}`)).status === 200);
  ok("lista pública de pedidos de acesso inclui o novo bloco", ((await anon().req("/api/access-requests/fractions")).data.blocks as string[]).includes(code));

  // ————— 3. Pedido de acesso aprovado com a fracção do novo cadastro —————
  console.log("\n3 Pedido de acesso com a fracção nova");
  const reqEmail = `morador.cfg.${tag}@exemplo.test`;
  const sub = await anon().req("/api/access-requests", { method: "POST", headers: { "x-forwarded-for": `10.77.${tag.length}.9` }, json: { name: `Morador Fictício Cfg ${tag}`, email: reqEmail, phone: "+244 923 000 111", block: code, number: "301", relation: "proprietario", notes: "", clientKey: key() } });
  ok("pedido público submetido para a fracção nova", sub.status === 202, sub.text);
  const pend = await prisma.accessRequest.findFirst({ where: { email: reqEmail, status: "pendente" } });
  ok("configurador não decide pedidos de acesso", (await cfg.req(`/api/access-requests/${pend?.id}/approve`, { method: "POST", json: {} })).status === 403);
  const ap = await ges.req(`/api/access-requests/${pend?.id}/approve`, { method: "POST", json: {} });
  ok("perfil operacional (Gestor) aprova o pedido", ap.status === 200, ap.text);
  const resident = await prisma.resident.findFirst({ where: { email: reqEmail } });
  ok("morador associado à fracção nova", resident?.apartmentId === aptId);
  const morPw = pw();
  ok("activação da conta do morador", await activate(reqEmail, morPw));
  const novo = new Client("novo morador");
  ok("novo morador inicia sessão", (await novo.login(reqEmail, morPw)).status === 200);
  const ns = await novo.state();
  ok("morador vê apenas os dados da sua fracção", onlyOwn(ns), JSON.stringify(ns.residents.map((r: { apartmentId: string }) => r.apartmentId)));

  // ————— 4. Vínculos e protecção das contas —————
  console.log("\n4 Vínculos preservados");
  const links = await cfg.req(`/api/apartments/${aptId}/links`);
  const L = links.data.links as { residents: number; total: number; deletable: boolean; summary: string } | undefined;
  ok("vínculos mostrados antes de desactivar/eliminar", links.status === 200 && !!L && L.residents >= 1 && !L.deletable, links.text);
  ok("desactivação recusada com morador activo", (await mk({ active: false })).status === 422);
  ok("eliminação recusada (fracção com vínculos)", (await cfg.action("deleteApartment", aptId)).status === 422);
  ok("número de fracção com vínculos não pode ser alterado", (await mk({ number: "302" })).status === 422);
  ok("configurador não altera o morador associado à fracção", (await mk({ residentId: "res_outro" })).status === 422 || (await prisma.apartment.findUnique({ where: { id: aptId } }))?.residentId === resident?.id);
  // mudança de fracção / e-mail no cadastro de moradores não dá acesso a outra fracção nem altera a conta
  const other = (await cfg.state()).apartments.find((a: { id: string; active: boolean }) => a.id !== aptId && a.active) as { id: string } | undefined;
  if (resident) {
    const r = { ...(ns.residents as { id: string }[]).find((x) => x.id === resident.id), apartmentId: other?.id ?? "apt_x", email: `alterado.${tag}@exemplo.test` };
    const mv = await cfg.action("saveResident", r);
    const after = await prisma.resident.findUnique({ where: { id: resident.id } });
    ok("configurador não muda o morador de fracção", mv.status !== 200 || after?.apartmentId === aptId, mv.text);
    const acct = await prisma.user.findUnique({ where: { email: reqEmail } });
    ok("alterar o e-mail do cadastro não altera a conta de acesso", acct?.email === reqEmail && acct.apartmentId === aptId);
    const ns2 = await novo.state();
    ok("o morador continua a ver só os dados da sua fracção", onlyOwn(ns2));
    ok("o morador não altera a sua fracção pelo próprio cadastro", (await novo.action("saveResident", { ...(ns2.residents as { id: string }[]).find((x) => x.id === resident.id), apartmentId: other?.id ?? "apt_x" })).status !== 200 || (await prisma.resident.findUnique({ where: { id: resident.id } }))?.apartmentId === aptId);
  }
  if (!empty) {
    // base povoada: uma fracção com quotas/pagamentos mantém o histórico
    const withQuotas = await prisma.quota.findFirst({ select: { apartmentId: true } });
    if (withQuotas) {
      const lk = (await cfg.req(`/api/apartments/${withQuotas.apartmentId}/links`)).data.links as { quotas: number; deletable: boolean };
      ok("fracção com quotas: vínculos contados e eliminação bloqueada", lk.quotas > 0 && !lk.deletable);
      const before = await prisma.quota.count({ where: { apartmentId: withQuotas.apartmentId } });
      ok("eliminação recusada", (await cfg.action("deleteApartment", withQuotas.apartmentId)).status === 422);
      ok("quotas, pagamentos e recibos preservados", (await prisma.quota.count({ where: { apartmentId: withQuotas.apartmentId } })) === before);
    }
    const aptBlocks = (await prisma.apartment.findMany({ distinct: ["block"], select: { block: true } })).map((a) => a.block);
    const known = new Set((await prisma.block.findMany({ select: { code: true } })).map((b) => b.code));
    ok("migração: todos os blocos das fracções existentes estão registados (zeros à esquerda preservados)", aptBlocks.every((b) => known.has(b)), aptBlocks.filter((b) => !known.has(b)).join(","));
  }

  // ————— 5. Conteúdo do site —————
  console.log("\n5 Conteúdo do site");
  const before = await cfg.req("/api/site/pages/inicio");
  ok("configurador abre a página inicial no editor", before.status === 200, before.text.slice(0, 200));
  const content = JSON.parse(JSON.stringify(before.data.content)) as Record<string, Record<string, unknown>>;
  const original = JSON.parse(JSON.stringify(before.data.content));
  const marker = `Título fictício ${tag}`;
  const slides = content.hero.slides as Record<string, unknown>[];
  slides[0] = { ...slides[0], title: marker };

  // imagem nova (rascunho)
  const form = new FormData();
  form.append("file", new File([new Uint8Array(PNG)], "imagem-ficticia.png", { type: "image/png" }));
  const up = await cfg.req("/api/site/images", { method: "POST", body: form });
  ok("carrega uma imagem para o site (PNG)", up.status === 201, up.text);
  const imgSrc = up.data.src as string;
  const badForm = new FormData();
  badForm.append("file", new File([new Uint8Array(Buffer.from("<svg onload=alert(1)>"))], "x.png", { type: "image/png" }));
  ok("ficheiro que não é imagem recusado (assinatura verificada no servidor)", (await cfg.req("/api/site/images", { method: "POST", body: badForm })).status === 415 || (await cfg.req("/api/site/images", { method: "POST", body: badForm })).status === 422);
  const ff = new FormData();
  ff.append("file", new File([new Uint8Array(PNG)], "x.png", { type: "image/png" }));
  ok("perfil sem permissão não carrega imagens (financeiro)", (await fin.req("/api/site/images", { method: "POST", body: ff })).status === 403);
  ok("imagem do rascunho não é pública", [403, 404].includes((await anon().req(imgSrc)).status));
  slides[0] = { ...slides[0], image: { src: imgSrc, alt: "Imagem fictícia de teste" } };

  // validações
  const bad1 = JSON.parse(JSON.stringify(content));
  bad1.hero.slides[0].title = "<script>alert(1)</script>";
  ok("HTML recusado nos textos", (await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content: bad1 } })).status === 422);
  const bad2 = JSON.parse(JSON.stringify(content));
  bad2.hero.slides[0].ctaHref = "javascript:alert(1)";
  ok("ligação insegura recusada", (await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content: bad2 } })).status === 422);
  const bad3 = JSON.parse(JSON.stringify(content));
  bad3.hero.slides[0].image = { src: imgSrc, alt: "" };
  ok("texto alternativo obrigatório", (await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content: bad3 } })).status === 422);

  // sem permissão
  for (const [l, c] of [["financeiro", fin], ["morador", mor], ["porteiro", por], ["anónimo", anon()]] as const) {
    ok(`${l}: não grava nem publica o site (API directa)`, [401, 403].includes((await c.req("/api/site/pages/inicio", { method: "PUT", json: { content } })).status) && [401, 403].includes((await c.req("/api/site/pages/inicio/publish", { method: "POST" })).status));
  }
  ok("anónimo não pré-visualiza rascunhos", (await anon().req("/api/site/preview?pagina=inicio")).status !== 307);

  // rascunho
  const sv = await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content, baseVersion: before.data.draftVersion } });
  ok("grava o rascunho", sv.status === 200, sv.text.slice(0, 300));
  ok("gravação com versão desactualizada recusada (conflito)", (await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content, baseVersion: before.data.draftVersion } })).status === 409);
  const pub0 = await anon().req("/");
  ok("o público ainda NÃO vê o rascunho", pub0.status === 200 && !pub0.text.includes(marker));

  // pré-visualização (Draft Mode) só para quem edita
  const pv = await cfg.req("/api/site/preview?pagina=inicio");
  const bypass = /__prerender_bypass=[^;]+/.exec(pv.headers.get("set-cookie") ?? "")?.[0];
  ok("pré-visualização activada (redirecciona para a página)", pv.status === 307 && pv.headers.get("location")?.endsWith("/") === true && !!bypass, String(pv.status));
  const prevPage = await fetch(BASE + "/", { headers: { cookie: `${cfg.cookie}; ${bypass}` } }).then((r) => r.text());
  ok("pré-visualização mostra o rascunho e o aviso", prevPage.includes(marker) && prevPage.includes("preview-banner"));
  const leak = await fetch(BASE + "/", { headers: { cookie: `${bypass}` } }).then((r) => r.text());
  ok("o cookie de pré-visualização sem sessão de editor não mostra o rascunho", !leak.includes(marker));

  // publicação
  const pb = await cfg.req("/api/site/pages/inicio/publish", { method: "POST" });
  ok("publica a página inicial", pb.status === 200, pb.text);
  let pub1 = await anon().req("/");
  if (!pub1.text.includes(marker)) pub1 = await anon().req("/"); // ISR: a primeira resposta pode ser a regeneração
  ok("o público vê a alteração publicada sem novo build", pub1.text.includes(marker));
  ok("a imagem publicada passa a ser pública", (await anon().req(imgSrc)).status === 200);
  const row = await prisma.sitePage.findUnique({ where: { key: "inicio" }, include: { history: { orderBy: { at: "desc" }, take: 2 } } });
  ok("auditoria: quem e quando (revisões rascunho/publicado)", row?.publishedBy === "Configurador Fictício" && row.history.some((h) => h.action === "publicado") && row.history.some((h) => h.action === "rascunho"));
  ok("registo na auditoria geral", (await prisma.auditEntry.count({ where: { action: { contains: "Conteúdo do site publicado" } } })) > 0);

  // repõe o conteúdo original (o teste não deixa alterações no site)
  const cur = await cfg.req("/api/site/pages/inicio");
  await cfg.req("/api/site/pages/inicio", { method: "PUT", json: { content: original, baseVersion: cur.data.draftVersion } });
  ok("reposição do conteúdo original publicada", (await adm.req("/api/site/pages/inicio/publish", { method: "POST" })).status === 200);

  // limpeza (só na base povoada partilhada pelas outras suites): remove os registos fictícios deste ensaio
  if (!empty) await cleanup(aptId, code, [reqEmail, cfgEmail]);

  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  process.exit(counts.fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
