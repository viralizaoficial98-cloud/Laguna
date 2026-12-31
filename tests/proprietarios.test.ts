/**
 * Associação de proprietários — testes de integração (dados FICTÍCIOS, removidos no fim).
 *
 *   BASE_URL=http://localhost:3100 DATABASE_URL=…/laguna_test npm run test:proprietarios
 *
 * Cenários: morador já cadastrado sem registo de titular, titular já existente, dois homónimos,
 * repetição da mesma associação, tipo «Proprietário» no cadastro sem vínculo automático,
 * colunas Proprietário e Morador na lista de fracções e pesquisa na página Proprietários.
 */
import "dotenv/config";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { matchesSearch } from "@/lib/utils";
import { BASE, Client, activate, counts, ok, pw } from "./helpers";

const tag = Date.now().toString(36).slice(-3).toUpperCase();
const BLOCK = `Z${tag}`;
const TOKEN = `Fict${tag}`;
const HOMONYM = `Maria Ficticia Homonima ${TOKEN}`;

type Candidate = { ref: string; kind: "titular" | "morador"; id: string; name: string; nif: string | null; phone: string | null; residentId: string | null; residence: { fraction: string | null; document: string | null } | null; owns: string[] };
type PartyRow = { id: string; name: string; nif: string | null; email: string | null; phone: string | null; phone2: string | null; archived: boolean; residentId: string | null; owns: { label: string }[]; rents: { label: string }[] };
type Fraction = { id: string; code: string; ownerName: string | null; ownerRegistered: boolean; residentName: string | null; tenantName: string | null };

async function bump() {
  const { bumpVersion } = await import("@/server/state");
  await prisma.$transaction((tx) => bumpVersion(tx));
}

async function cleanup() {
  const apts = await prisma.apartment.findMany({ where: { block: BLOCK }, select: { id: true } });
  const ids = apts.map((a) => a.id);
  const parties = await prisma.party.findMany({ where: { name: { contains: TOKEN } }, select: { id: true } });
  await prisma.activeHolderSlot.deleteMany({ where: { apartmentId: { in: ids } } });
  await prisma.fractionHolder.deleteMany({ where: { OR: [{ apartmentId: { in: ids } }, { partyId: { in: parties.map((p) => p.id) } }] } });
  await prisma.party.deleteMany({ where: { id: { in: parties.map((p) => p.id) } } });
  await prisma.occupancy.deleteMany({ where: { apartmentId: { in: ids } } });
  await prisma.apartment.updateMany({ where: { id: { in: ids } }, data: { residentId: null } });
  await prisma.resident.deleteMany({ where: { name: { contains: TOKEN } } });
  await prisma.apartment.deleteMany({ where: { id: { in: ids } } });
  await prisma.block.deleteMany({ where: { code: BLOCK } });
  await bump();
}

async function main() {
  console.log(`Servidor: ${BASE} · bloco fictício ${BLOCK}\n`);
  await cleanup();
  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    await C[u.role].login(u.email, p);
  }
  const ges = C.gestor;

  // --- cadastro fictício: 4 fracções, 3 moradores (dois homónimos) e 1 titular já existente
  await prisma.block.create({ data: { id: `blk_${BLOCK}`, code: BLOCK, name: `Bloco ${BLOCK} (teste)` } });
  const apt = (n: string) => ({ id: `apt_${BLOCK}_${n}`, block: BLOCK, number: n, floor: Number(n[0]), typology: "T2" as const, status: "vago", active: true, provisional: false, ownerName: "" });
  await prisma.apartment.createMany({ data: ["101", "102", "103", "104", "105"].map(apt) });
  const A = (n: string) => `apt_${BLOCK}_${n}`;
  const code = (n: string) => `${BLOCK}-${n}`;
  const since = new Date("2026-01-15T00:00:00.000Z");
  const res = (id: string, name: string, n: string, doc: string, phone: string) => ({ id: `res_${BLOCK}_${id}`, name, email: `${id.toLowerCase()}.${tag.toLowerCase()}@exemplo.invalid`, phone, documentId: doc, apartmentId: A(n), type: "proprietario", status: "activo", since, dependents: "[]" });
  await prisma.resident.createMany({
    data: [res("ANA", `Ana Ficticia Moradora ${TOKEN}`, "101", "000111222LA001", "+244 923 000 111"), res("M1", HOMONYM, "102", "000333444LA002", "+244 923 000 222"), res("M2", HOMONYM, "103", "000555666LA003", "+244 923 000 333")],
  });
  for (const [r, n] of [["ANA", "101"], ["M1", "102"], ["M2", "103"]]) {
    await prisma.apartment.update({ where: { id: A(n) }, data: { residentId: `res_${BLOCK}_${r}`, status: "ocupado" } });
    await prisma.occupancy.create({ data: { id: `occ_${BLOCK}_${r}`, apartmentId: A(n), residentId: `res_${BLOCK}_${r}`, residentName: r, from: since } });
  }
  await prisma.party.create({ data: { id: `pty_${BLOCK}_EX`, name: `Bento Ficticio Titular ${TOKEN}`, normalizedName: `bentoficticiotitular${TOKEN.toLowerCase()}`, kind: "pessoa", nif: `5000${tag}99`, phone: "+244 912 345 678" } });
  await bump();

  console.log("1 Tipo «Proprietário» no cadastro não cria vínculo");
  ok("morador com tipo Proprietário não tem registo de titular", (await prisma.party.count({ where: { residentId: `res_${BLOCK}_ANA` } })) === 0);
  let fr = (await ges.req("/api/fractions")).data.fractions as Fraction[];
  const f101 = () => fr.find((f) => f.id === A("101"))!;
  ok("fracção sem proprietário registado até o gestor confirmar", f101() && !f101().ownerRegistered && f101().residentName?.startsWith("Ana Ficticia"));

  console.log("\n2 Registo existente: titulares e moradores");
  ok("porteiro não lista candidatos", (await C.porteiro.req("/api/holders")).status === 403);
  ok("financeiro não lista candidatos (sem holders.manage)", (await C.financeiro.req("/api/holders")).status === 403);
  let cand = (await ges.req("/api/holders")).data.candidates as Candidate[];
  const ana = cand.find((c) => c.ref === `res:res_${BLOCK}_ANA`);
  ok("morador sem registo de titular aparece como candidato", ana?.kind === "morador" && ana.residence?.fraction === code("101"));
  ok("titular já existente aparece como candidato", cand.some((c) => c.ref === `pty:pty_${BLOCK}_EX` && c.kind === "titular"));
  const homs = cand.filter((c) => c.name === HOMONYM);
  ok("dois homónimos aparecem separados", homs.length === 2 && new Set(homs.map((h) => h.id)).size === 2);
  ok("homónimos distinguíveis (documento, contacto e fracção)", homs[0]?.residence?.document !== homs[1]?.residence?.document && homs[0]?.phone !== homs[1]?.phone && homs[0]?.residence?.fraction !== homs[1]?.residence?.fraction);
  const find = (q: string) => cand.filter((c) => matchesSearch([c.name, c.nif, c.residence?.document, c.phone, c.residence?.fraction, ...c.owns], q)).map((c) => c.ref);
  ok("pesquisa por nome parcial (sem acentos/maiúsculas)", find(`ana ficticia moradora ${TOKEN.toLowerCase()}`).includes(`res:res_${BLOCK}_ANA`));
  ok("pesquisa por documento do morador", find("000111222LA001").includes(`res:res_${BLOCK}_ANA`));
  ok("pesquisa por NIF do titular", find(`5000${tag}99`).includes(`pty:pty_${BLOCK}_EX`));

  console.log("\n3 Associar um morador como proprietário");
  const before = await prisma.party.count();
  let r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("101"), role: "proprietario", residentId: `res_${BLOCK}_ANA` } });
  ok("associação aceite", r.status === 200 && r.data.status === "criado" && r.data.createdParty === true, JSON.stringify(r.data));
  const anaParty = await prisma.party.findFirst({ where: { residentId: `res_${BLOCK}_ANA` } });
  ok("registo de titular criado com os dados do morador e ligado pelo identificador", anaParty?.name === `Ana Ficticia Moradora ${TOKEN}` && anaParty.phone === "+244 923 000 111" && !!anaParty.email && /000111222LA001/.test(anaParty.notes ?? ""));
  ok("exactamente um registo novo", (await prisma.party.count()) === before + 1);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("101"), role: "proprietario", residentId: `res_${BLOCK}_ANA` } });
  ok("repetir a mesma associação: inalterado", r.data.status === "inalterado" && r.data.createdParty === false);
  ok("repetir não cria duplicados (registo nem titularidade)", (await prisma.party.count({ where: { residentId: `res_${BLOCK}_ANA` } })) === 1 && (await prisma.fractionHolder.count({ where: { apartmentId: A("101") } })) === 1);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("104"), role: "proprietario", residentId: `res_${BLOCK}_ANA` } });
  ok("o mesmo morador como proprietário de outra fracção reutiliza o registo", r.data.status === "criado" && r.data.partyId === anaParty?.id && r.data.createdParty === false);
  cand = (await ges.req("/api/holders")).data.candidates as Candidate[];
  ok("morador já ligado aparece uma só vez (como titular)", cand.filter((c) => c.residentId === `res_${BLOCK}_ANA`).length === 1 && cand.find((c) => c.residentId === `res_${BLOCK}_ANA`)?.kind === "titular");

  console.log("\n4 Homónimos");
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("102"), role: "proprietario", residentId: `res_${BLOCK}_M1` } });
  const p1 = r.data.partyId as string;
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("103"), role: "proprietario", residentId: `res_${BLOCK}_M2` } });
  const p2 = r.data.partyId as string;
  ok("dois homónimos ficam com registos distintos (não associados pelo nome)", !!p1 && !!p2 && p1 !== p2, `${p1} ${p2}`);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("104"), role: "inquilino", party: { name: HOMONYM.toUpperCase() } } });
  ok("«Novo registo» com nome já existente pede confirmação", r.status === 409 && r.data.code === "homonimo" && (r.data.parties as unknown[]).length === 2);
  ok("sem confirmação nada é gravado", (await prisma.fractionHolder.count({ where: { apartmentId: A("104"), role: "inquilino" } })) === 0);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("104"), role: "inquilino", party: { name: HOMONYM, phone: "+244 923 000 444" }, confirmHomonym: true } });
  ok("confirmado como outra pessoa: cria um terceiro registo", r.status === 200 && r.data.createdParty === true && r.data.partyId !== p1 && r.data.partyId !== p2);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("104"), role: "inquilino", partyId: p1 } });
  ok("ou escolher o registo existente: substitui e mantém histórico", r.data.status === "substituido" && (await prisma.fractionHolder.count({ where: { apartmentId: A("104"), role: "inquilino" } })) === 2);

  console.log("\n5 Titular já existente e histórico");
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("101"), role: "proprietario", partyId: `pty_${BLOCK}_EX` } });
  ok("substituir pelo titular existente", r.data.status === "substituido" && r.data.createdParty === false);
  const hist = await prisma.fractionHolder.findMany({ where: { apartmentId: A("101"), role: "proprietario" }, orderBy: { createdAt: "asc" } });
  ok("histórico de titularidade preservado", hist.length === 2 && !hist[0].active && !!hist[0].to && hist[1].active);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("101"), role: "proprietario", residentId: `res_${BLOCK}_ANA` } });
  ok("voltar a associar o morador reutiliza o mesmo registo", r.data.partyId === anaParty?.id && (await prisma.party.count({ where: { residentId: `res_${BLOCK}_ANA` } })) === 1);
  r = await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("105"), role: "proprietario", partyId: `pty_${BLOCK}_EX` } });
  ok("titular existente associado a outra fracção", r.data.status === "criado" && r.data.createdParty === false);
  ok("porteiro não pode associar", (await C.porteiro.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("103"), role: "proprietario", residentId: `res_${BLOCK}_ANA` } })).status === 403);
  ok("morador inexistente recusado", (await ges.req("/api/holders", { method: "POST", json: { op: "assign", apartmentId: A("103"), role: "proprietario", residentId: "res_inexistente" } })).status === 404);

  console.log("\n6 Fracções e Proprietários depois de guardar");
  fr = (await ges.req("/api/fractions")).data.fractions as Fraction[];
  ok("fracção 101: proprietário e morador (a mesma pessoa) nas duas colunas", f101().ownerRegistered && f101().ownerName === `Ana Ficticia Moradora ${TOKEN}` && f101().residentName === `Ana Ficticia Moradora ${TOKEN}`);
  ok("fracção 104: proprietário associado sem morador", fr.find((f) => f.id === A("104"))?.ownerName === `Ana Ficticia Moradora ${TOKEN}`);
  const st = await ges.state();
  ok("cadastro de apartamentos actualizado (ownerName)", (st.apartments as { id: string; ownerName?: string }[]).find((a) => a.id === A("101"))?.ownerName === `Ana Ficticia Moradora ${TOKEN}`);
  const parties = ((await ges.req("/api/parties")).data.parties as PartyRow[]).filter((p) => !p.archived && p.owns.length);
  const search = (q: string) => parties.filter((p) => matchesSearch([p.name, p.nif, p.email, p.phone, p.phone2, ...p.owns.map((o) => o.label), ...p.rents.map((o) => o.label)], q));
  const anaRows = parties.filter((p) => p.id === anaParty?.id);
  ok("titular de várias fracções aparece uma única vez", anaRows.length === 1 && anaRows[0].owns.length === 2, anaRows[0]?.owns.map((o) => o.label).join(","));
  ok("pesquisa por nome completo", search(`Ana Ficticia Moradora ${TOKEN}`).some((p) => p.id === anaParty?.id));
  ok("pesquisa por nome parcial", search(`moradora ${TOKEN.toLowerCase()}`).some((p) => p.id === anaParty?.id));
  ok("pesquisa por código da fracção (01-101 / 01 101)", search(code("104")).some((p) => p.id === anaParty?.id) && search(`${BLOCK} 104`).some((p) => p.id === anaParty?.id));
  ok("pesquisa por contacto (com e sem espaços)", search("923 000 111").some((p) => p.id === anaParty?.id) && search("923000111").some((p) => p.id === anaParty?.id) && search(`ana.${tag.toLowerCase()}@`).some((p) => p.id === anaParty?.id));
  ok("pesquisa por NIF (completo e parcial)", search(`5000${tag}99`).some((p) => p.id === `pty_${BLOCK}_EX`) && search(`5000${tag}`).some((p) => p.id === `pty_${BLOCK}_EX`));
  ok("pesquisa por telefone do titular existente", search("+244912345678").some((p) => p.id === `pty_${BLOCK}_EX`));
  ok("homónimos titulares aparecem como dois registos", parties.filter((p) => p.name === HOMONYM).length === 2);

  await cleanup();
  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam (${BASE})`);
  await prisma.$disconnect();
  process.exit(counts.fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await cleanup().catch(() => {});
  process.exit(1);
});
