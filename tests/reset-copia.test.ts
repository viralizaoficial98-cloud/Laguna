/**
 * Validação DEPOIS da limpeza (scripts/reset-operational-data.ts) — só numa CÓPIA da base.
 * Activa contas (define palavras-passe de teste) e cria registos fictícios: nunca correr em produção.
 *
 *   RESET_TEST_COPY=1 REMOVED_EMAIL=<email removido> BASE_URL=http://localhost:3200 \
 *     DATABASE_URL=<cópia> npm run test:reset-copia
 */
import "dotenv/config";
import { BASE, Client, activate, counts, ok, pw } from "./helpers";
import { poolConfig, prisma } from "@/server/db";

async function main() {
  const db = poolConfig().database;
  if (process.env.RESET_TEST_COPY !== "1" || !/(copy|copia|teste|test)/i.test(db)) {
    console.error(`Recusado: este teste altera contas e cria registos. Use uma cópia (base actual: ${db}) e RESET_TEST_COPY=1.`);
    process.exit(2);
  }
  const removed = process.env.REMOVED_EMAIL ?? "";
  const anon = () => new Client("anon");

  console.log("\n1 Arranque e site público");
  const h = await anon().req("/api/health");
  ok("/api/health responde ok com a base", h.status === 200 && h.data.ok === true && h.data.database === "ok", h.text);
  const siteFiles = await prisma.storedFile.findMany({ where: { category: "site" } });
  for (const p of ["/", "/sobre", "/apartamentos", "/infraestruturas", "/galeria", "/comunicados", "/contactos"]) {
    const r = await anon().req(p);
    ok(`página pública ${p}`, r.status === 200, String(r.status));
  }
  const pages = await prisma.sitePage.findMany();
  const idsIn = (v: string) => [...v.matchAll(/fil_[A-Za-z0-9_-]{16}/g)].map((m) => m[0]);
  const publishedIds = new Set(pages.flatMap((pg) => idsIn(pg.published ?? "")));
  const usedIds = new Set(pages.flatMap((pg) => idsIn(`${pg.draft ?? ""} ${pg.published ?? ""}`)));
  ok("todas as imagens referidas pelo conteúdo (rascunho e publicado) existem", [...usedIds].every((id) => siteFiles.some((f) => f.id === id)));
  let pubOk = 0;
  for (const id of publishedIds) if ((await anon().req(`/api/site/images/${id}`)).status === 200) pubOk++;
  ok(`imagens publicadas servidas ao público (${pubOk}/${publishedIds.size})`, pubOk === publishedIds.size);

  console.log("\n2 Contas");
  ok("conta removida já não existe", removed !== "" && (await prisma.user.count({ where: { email: removed } })) === 0);
  const rm = await anon().login(removed, "qualquer-palavra-passe-1A!");
  ok("conta removida não entra", rm.status === 401 || rm.status === 400, String(rm.status));
  const admin = await prisma.user.findFirstOrThrow({ where: { role: "administrador", status: "activo" } });
  const gestor = await prisma.user.findFirstOrThrow({ where: { role: "gestor", status: "activo" } });
  const p = pw();
  await activate(admin.email, p);
  await activate(gestor.email, p);
  const adm = new Client("adm");
  const ges = new Client("ges");
  ok("entra com o Administrador preservado", (await adm.login(admin.email, p)).status === 200);
  ok("entra com o Gestor Operacional preservado", (await ges.login(gestor.email, p)).status === 200);
  let editOk = 0;
  for (const f of siteFiles) if ((await adm.req(`/api/site/images/${f.id}`)).status === 200) editOk++;
  ok(`todas as imagens do site (incl. rascunhos) abrem para a Administração (${editOk}/${siteFiles.length})`, editOk === siteFiles.length);
  const s0 = await adm.state();
  ok("dados a recadastrar vazios (blocos, fracções, moradores, quotas, pagamentos, reservas, visitas, despesas)", ["blocks", "apartments", "residents", "quotas", "payments", "reservations", "visits", "expenses", "moveOuts", "charges", "occupancies"].every((k) => (s0[k] as unknown[]).length === 0), ["blocks", "apartments", "residents", "quotas", "payments"].map((k) => `${k}=${(s0[k] as unknown[]).length}`).join(" "));
  const exMor = await prisma.user.findFirst({ where: { role: "morador", status: "activo" } });
  let morClient: Client | null = null;
  if (exMor) {
    ok("morador preservado sem vínculo operacional", !exMor.residentId && !exMor.apartmentId && !exMor.block);
    await activate(exMor.email, p);
    morClient = new Client("mor");
    ok("morador preservado continua a entrar (sem fracção até ao novo cadastro)", (await morClient.login(exMor.email, p)).status === 200);
    const sm = await morClient.state();
    ok("estado do morador sem dados de terceiros", (sm.quotas as unknown[]).length === 0 && (sm.payments as unknown[]).length === 0);
  }

  console.log("\n3 Novo cadastro (bloco, fracção, morador)");
  const code = "01";
  const b = await ges.action("saveBlock", { id: `blk_${code}`, code, name: `Bloco ${code}`, description: "Bloco de ensaio", active: true });
  ok("regista o bloco 01", b.status === 200, b.text.slice(0, 200));
  const a = await ges.action("saveApartment", { id: `apt_${code}_101`, block: code, number: "101", floor: 1, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" });
  ok("regista a fracção 01 · 101", a.status === 200, a.text.slice(0, 200));
  const a2 = await ges.action("saveApartment", { id: `apt_${code}_102`, block: code, number: "102", floor: 1, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" });
  ok("regista a fracção 01 · 102", a2.status === 200, a2.text.slice(0, 200));
  if (exMor) {
    const link = await adm.req(`/api/users/${exMor.id}`, { method: "PATCH", json: { apartmentId: `apt_${code}_102` } });
    const after = await prisma.user.findUniqueOrThrow({ where: { id: exMor.id } });
    ok("morador preservado volta a ser ligado à nova fracção (cria o cadastro de morador)", link.status === 200 && after.apartmentId === `apt_${code}_102` && !!after.residentId && (await prisma.resident.count({ where: { id: after.residentId! } })) === 1, link.text.slice(0, 200));
  }

  console.log("\n4 Solicitar acesso");
  const fr = await anon().req("/api/access-requests/fractions");
  ok("lista pública mostra só a nova fracção livre", fr.status === 200 && (fr.data.fractions as { block: string; number: string }[]).some((x) => x.block === code && x.number === "101"), fr.text);
  const tag = Date.now().toString(36);
  const req = await anon().req("/api/access-requests", { method: "POST", headers: { "x-forwarded-for": "10.77.0.1" }, json: { name: "Morador Fictício Ensaio", email: `ficticio.${tag}@exemplo.test`, phone: "+244 923 000 000", block: code, number: "101", relation: "proprietario", notes: "", clientKey: `ck_${tag}_${"x".repeat(12)}` } });
  ok("pedido de acesso recebido", req.status === 202, req.text.slice(0, 200));
  const ar = await prisma.accessRequest.findFirstOrThrow({ where: { email: `ficticio.${tag}@exemplo.test` } });
  const ap = await ges.req(`/api/access-requests/${ar.id}/approve`, { method: "POST", json: {} });
  ok("gestor aprova: cria o morador e a conta ligados à fracção", ap.status === 200 && ap.data.status === "aprovado", ap.text.slice(0, 200));
  const nu = await prisma.user.findUnique({ where: { email: `ficticio.${tag}@exemplo.test` } });
  ok("nova conta de morador ligada ao cadastro", !!nu?.residentId && nu.apartmentId === `apt_${code}_101`);
  const s1 = await adm.state();
  ok("cadastro novo visível no estado", (s1.blocks as unknown[]).length === 1 && (s1.apartments as unknown[]).length === 2 && (s1.residents as unknown[]).length === (exMor ? 2 : 1));

  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam (${BASE})`);
  await prisma.$disconnect();
  process.exit(counts.fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
