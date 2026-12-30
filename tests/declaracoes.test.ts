/**
 * Declarações (titular, emissão com/sem assinatura, descarregamento, verificação por QR) e menu do Gestor
 * Financeiro — testes de integração com dados FICTÍCIOS numa base de TESTE povoada.
 *
 *   BASE_URL=http://localhost:3100 DATABASE_URL=…/laguna_test npm run test:declaracoes
 *
 * Os registos auxiliares (moradores, fracção e conta fictícios) são removidos no fim; as declarações ficam
 * (numeração sequencial, como em produção).
 */
import "dotenv/config";
import { randomBytes } from "node:crypto";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { navForRole } from "@/config/navigation";
import { BASE, Client, activate, counts, ok, pw, signaturePng } from "./helpers";

const tag = randomBytes(3).toString("hex");
const LONG = `Maria da Conceição Fernandes de Albuquerque Vasconcelos dos Santos Pereira ${tag}`;
type D = { id: string; number: string; status: string; subjectName: string; holderRef: string | null; signatureMode: string | null; verificationCode: string | null; pdfFileId: string | null; residentId: string | null; requesterResidentId: string | null };

/** Texto de um PDF do jsPDF (sem compressão): os textos aparecem como (…) Tj, em WinAnsi. */
const pdfText = (buf: Buffer) =>
  buf
    .toString("latin1")
    .replace(/\\(\d{3})/g, (_, o) => String.fromCharCode(parseInt(o, 8)))
    .replace(/\x97/g, "—");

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
  const morUser = await prisma.user.findUniqueOrThrow({ where: { email: "manuel.muenho@residenciallaguna.ao" } });
  const homeApt = morUser.apartmentId!;

  // ——— dados auxiliares fictícios ———
  // fracção com dois moradores: a do morador de demonstração + um segundo morador (nome longo)
  const second = await prisma.resident.create({ data: { id: `res_t${tag}`, name: LONG, email: `segundo.${tag}@exemplo.test`, phone: "", documentId: "", apartmentId: homeApt, type: "inquilino", status: "activo", since: new Date("2026-01-01T00:00:00Z"), dependents: "[]" } });
  // fracção sem moradores
  const emptyApt = await prisma.apartment.create({ data: { id: `apt_01_9${tag.slice(0, 3)}`, block: "01", number: `9${tag.slice(0, 3)}`, floor: 9, typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" } });
  // morador de OUTRA fracção, com conta (para provar a recusa)
  const otherRes = await prisma.resident.findFirstOrThrow({ where: { status: "activo", apartmentId: { not: homeApt }, id: { notIn: (await prisma.user.findMany({ where: { residentId: { not: null } }, select: { residentId: true } })).map((u) => u.residentId!) } } });
  const otherEmail = `outra.conta.${tag}@exemplo.test`;
  await prisma.user.create({ data: { id: `usr_t${tag}`, name: "Outra Conta Fictícia", email: otherEmail, role: "morador", title: "Morador", status: "pendente_activacao", residentId: otherRes.id, apartmentId: otherRes.apartmentId, createdBy: "testes" } });
  const otherPw = pw();
  await activate(otherEmail, otherPw);
  const other = new Client("outro morador");
  ok("conta fictícia de outra fracção inicia sessão", (await other.login(otherEmail, otherPw)).status === 200);
  await prisma.$executeRawUnsafe("UPDATE app_meta SET dataVersion = dataVersion + 1 WHERE id = 1");

  // assinatura do gestor (para a emissão com assinatura)
  const form = new FormData();
  form.append("file", new File([new Uint8Array(signaturePng())], "assinatura.png", { type: "image/png" }));
  form.append("displayName", "Nelson Rodrigues");
  form.append("title", "Gestor Operacional");
  ok("gestor tem assinatura activa", (await ges.req("/api/signature", { method: "POST", body: form })).status === 201);

  // ————— 2. Titular da declaração —————
  console.log("\n2 Titular da declaração");
  const el = await ges.req(`/api/declarations/eligible?apartmentId=${homeApt}&typeCode=morada`);
  const cands = (el.data.candidates ?? []) as { ref: string; name: string }[];
  ok("fracção com dois moradores: lista os dois com o nome completo", el.status === 200 && cands.some((c) => c.name === LONG) && cands.some((c) => c.ref === `res:${morUser.residentId}`), el.text.slice(0, 300));
  const elEmpty = await ges.req(`/api/declarations/eligible?apartmentId=${emptyApt.id}&typeCode=morada`);
  ok("fracção sem moradores: lista vazia", elEmpty.status === 200 && (elEmpty.data.candidates as unknown[]).length === 0);
  ok("financeiro e morador não consultam a lista de titulares", (await fin.req(`/api/declarations/eligible?apartmentId=${homeApt}`)).status === 403 && (await mor.req(`/api/declarations/eligible?apartmentId=${homeApt}`)).status === 403);
  const otherApt = otherRes.apartmentId!;
  const bad = await ges.req("/api/declarations", { method: "POST", json: { typeCode: "morada", apartmentId: otherApt, holder: `res:${second.id}`, purpose: "Teste" } });
  ok("API rejeita titular que pertence a outra fracção", bad.status === 422, bad.text);
  ok("API rejeita emissão sem titular válido numa fracção sem moradores", (await ges.req("/api/declarations", { method: "POST", json: { typeCode: "morada", apartmentId: emptyApt.id, subject: "morador" } })).status === 400);
  const cr = await ges.req("/api/declarations", { method: "POST", json: { typeCode: "morada", apartmentId: homeApt, holder: `res:${second.id}`, purpose: "Actualização bancária (teste)" } });
  const dUns = cr.data.declaration as D;
  ok("gestor cria a declaração com o segundo morador como titular", cr.status === 201 && dUns.subjectName === LONG && dUns.residentId === second.id, cr.text.slice(0, 300));

  // pré-visualização
  ok("prepara (texto com o titular escolhido)", (await ges.req(`/api/declarations/${dUns.id}`, { method: "POST", json: { op: "prepare", holder: `res:${second.id}` } })).status === 200);
  const pv = await fetch(`${BASE}/api/declarations/${dUns.id}/pdf?previa=sem_assinatura`, { headers: { cookie: ges.cookie } });
  const pvBuf = Buffer.from(await pv.arrayBuffer());
  const pvText = pdfText(pvBuf);
  ok("pré-visualização PDF (sem assinatura) com marca e nome completo", pv.status === 200 && pv.headers.get("content-type") === "application/pdf" && pvText.includes("PRÉ-VISUALIZAÇÃO") && pvText.includes("Maria da Concei"));
  ok("morador não abre a pré-visualização", (await mor.req(`/api/declarations/${dUns.id}/pdf?previa=sem_assinatura`)).status === 403);

  // ————— 3. Emissão sem assinatura —————
  console.log("\n3 Emissão sem assinatura");
  ok("emissão exige confirmação", (await ges.req(`/api/declarations/${dUns.id}`, { method: "POST", json: { op: "issue_unsigned" } })).status === 400);
  ok("financeiro não emite", (await fin.req(`/api/declarations/${dUns.id}`, { method: "POST", json: { op: "issue_unsigned", confirm: true } })).status === 403);
  const iu = await ges.req(`/api/declarations/${dUns.id}`, { method: "POST", json: { op: "issue_unsigned", confirm: true } });
  const dU = iu.data.declaration as D;
  ok("emitida sem assinatura", iu.status === 200 && dU.status === "emitida" && dU.signatureMode === "sem_assinatura" && !!dU.verificationCode, iu.text.slice(0, 300));
  const rowU = await prisma.declaration.findUniqueOrThrow({ where: { id: dUns.id } });
  ok("registo: modo, emissor, data; sem signatário", rowU.signatureMode === "sem_assinatura" && rowU.issuedByName === "Nelson Rodrigues" && !!rowU.issuedAt && !rowU.signerName && !rowU.signedAt && /^DEC-\d{4}-\d{4}$/.test(rowU.number));
  const pdfU = await fetch(`${BASE}/api/declarations/${dUns.id}/pdf`, { headers: { cookie: ges.cookie } });
  const tU = pdfText(Buffer.from(await pdfU.arrayBuffer()));
  ok("gestor descarrega o PDF", pdfU.status === 200 && pdfU.headers.get("content-type") === "application/pdf");
  ok("PDF: «A Administração», sem «O Gestor Operacional»", tU.includes("A Administração") && !tU.includes("Gestor Operacional"));
  ok("PDF: sem a linha «Bloco · Tipologia»; fracção completa", !tU.includes("Tipologia") && tU.includes(homeApt.replace(/^apt_/, "").replace("_", "-")));
  ok("PDF: rodapé com +244 927 527 294 (sem +244 945 177 760)", tU.includes("927 527 294") && !tU.includes("945 177 760"));
  ok("PDF sem assinatura: sem nota de assinatura aplicada; mantém QR e código", !tU.includes("Assinatura por imagem") && tU.includes(`Código: ${dU.verificationCode}`) && tU.includes("/Subtype /Image"));
  ok("PDF: nome completo longo do titular", tU.includes("Maria da Concei"));
  // verificação pública
  const vU = await new Client("anon").req(`/api/verify?codigo=${dU.verificationCode}`);
  ok("verificação: nome completo do titular (sem iniciais)", vU.data.holder === LONG, JSON.stringify(vU.data));
  ok("verificação: «Emitido por» + «Emitido sem assinatura»", vU.data.signed === false && vU.data.issuer === "Nelson Rodrigues" && vU.data.signer === null && vU.data.signatureMode === "sem_assinatura");

  // ————— 4. Pedido do morador: emissão sem assinatura e descarregamento —————
  console.log("\n4 Pedido do morador");
  const mine = ((await mor.req("/api/declarations")).data.declarations as D[]).filter((d) => ["solicitada", "em_analise", "aguardando_assinatura"].includes(d.status) && d.requesterResidentId === morUser.residentId);
  for (const d of mine) await ges.req(`/api/declarations/${d.id}`, { method: "POST", json: { op: "cancel", reason: "limpeza de teste" } });
  const rq = await mor.req("/api/declarations", { method: "POST", json: { typeCode: "residencia", purpose: "Escola (teste)" } });
  const dReq = rq.data.declaration as D;
  ok("morador solicita declaração", rq.status === 201 && dReq.requesterResidentId === morUser.residentId);
  await ges.req(`/api/declarations/${dReq.id}`, { method: "POST", json: { op: "review" } });
  const pre = await ges.req(`/api/declarations/${dReq.id}`);
  ok("pedido: titular pré-seleccionado = requerente", pre.data.holderRef === `res:${morUser.residentId}`);
  // o gestor escolhe outro titular da mesma fracção
  const prep = await ges.req(`/api/declarations/${dReq.id}`, { method: "POST", json: { op: "prepare", holder: `res:${second.id}` } });
  const dPrep = prep.data.declaration as D;
  ok("titular alterado pelo emissor; o requerente mantém-se", prep.status === 200 && dPrep.subjectName === LONG && dPrep.requesterResidentId === morUser.residentId, prep.text.slice(0, 200));
  ok("histórico regista a mudança de titular", (await prisma.declaration.findUniqueOrThrow({ where: { id: dReq.id } })).history.includes("Titular:"));
  // e volta ao requerente (caso habitual)
  await ges.req(`/api/declarations/${dReq.id}`, { method: "POST", json: { op: "prepare", holder: `res:${morUser.residentId}` } });
  ok("morador não descarrega antes da emissão", (await mor.req(`/api/declarations/${dReq.id}/pdf`)).status !== 200);
  const iuR = await ges.req(`/api/declarations/${dReq.id}`, { method: "POST", json: { op: "issue_unsigned", confirm: true } });
  ok("pedido emitido sem assinatura", iuR.status === 200);
  const myList = (await mor.req("/api/declarations")).data.declarations as D[];
  ok("requerente vê a declaração emitida", myList.some((d) => d.id === dReq.id && d.status === "emitida"));
  const dl = await fetch(`${BASE}/api/declarations/${dReq.id}/pdf`, { headers: { cookie: mor.cookie } });
  ok("requerente descarrega o PDF sem assinatura", dl.status === 200 && dl.headers.get("content-type") === "application/pdf");
  ok("outra conta: acesso recusado (rota da declaração)", (await other.req(`/api/declarations/${dReq.id}/pdf`)).status === 403);
  const fileId = (await prisma.declaration.findUniqueOrThrow({ where: { id: dReq.id } })).pdfFileId!;
  ok("outra conta: acesso recusado (ficheiro directo)", (await other.req(`/api/files/${fileId}`)).status === 403);
  ok("sem sessão: recusado", (await new Client("anon").req(`/api/declarations/${dReq.id}/pdf`)).status === 401);
  // requerente mantém o acesso quando o titular é outro morador
  const rq2 = await mor.req("/api/declarations", { method: "POST", json: { typeCode: "morada", purpose: "Banco (teste)" } });
  const d2 = rq2.data.declaration as D;
  await ges.req(`/api/declarations/${d2.id}`, { method: "POST", json: { op: "review" } });
  await ges.req(`/api/declarations/${d2.id}`, { method: "POST", json: { op: "prepare", holder: `res:${second.id}` } });
  await ges.req(`/api/declarations/${d2.id}`, { method: "POST", json: { op: "issue_unsigned", confirm: true } });
  ok("titular diferente: o requerente continua a descarregar", (await fetch(`${BASE}/api/declarations/${d2.id}/pdf`, { headers: { cookie: mor.cookie } })).status === 200);
  ok("titular diferente: outra conta continua recusada", (await other.req(`/api/declarations/${d2.id}/pdf`)).status === 403);

  // ————— 5. Emissão com assinatura —————
  console.log("\n5 Emissão com assinatura");
  const cs = await ges.req("/api/declarations", { method: "POST", json: { typeCode: "morada", apartmentId: homeApt, holder: `res:${morUser.residentId}`, purpose: "Teste com assinatura" } });
  const dS = cs.data.declaration as D;
  await ges.req(`/api/declarations/${dS.id}`, { method: "POST", json: { op: "prepare" } });
  const pvS = await fetch(`${BASE}/api/declarations/${dS.id}/pdf?previa=com_assinatura`, { headers: { cookie: ges.cookie } });
  ok("pré-visualização com assinatura (sem imagem aplicada)", pvS.status === 200 && pdfText(Buffer.from(await pvS.arrayBuffer())).includes("aplicada na emissão"));
  const sg = await ges.req(`/api/declarations/${dS.id}`, { method: "POST", json: { op: "sign", confirm: true } });
  const dSg = sg.data.declaration as D;
  ok("emitida com assinatura", sg.status === 200 && dSg.signatureMode === "com_assinatura");
  const tS = pdfText(Buffer.from(await (await fetch(`${BASE}/api/declarations/${dS.id}/pdf`, { headers: { cookie: ges.cookie } })).arrayBuffer()));
  ok("PDF com assinatura: «A Administração», nome do signatário, nota de assinatura", tS.includes("A Administração") && tS.includes("Nelson Rodrigues — Administração") && tS.includes("Assinatura por imagem") && !tS.includes("Gestor Operacional"));
  ok("PDF com assinatura: rodapé e sem «Bloco · Tipologia»", tS.includes("927 527 294") && !tS.includes("Tipologia"));
  const vS = await new Client("anon").req(`/api/verify?codigo=${dSg.verificationCode}`);
  ok("verificação: «Assinado por» Nelson Rodrigues", vS.data.signed === true && vS.data.signer === "Nelson Rodrigues" && vS.data.holder === "Manuel Muenho", JSON.stringify(vS.data));
  const vPage = await new Client("anon").req(`/verificar?codigo=${dSg.verificationCode}`);
  ok("página /verificar abre (o QR só contém o código)", vPage.status === 200 && !vPage.text.includes("Manuel Muenho"));

  // ————— 6. Declarações anteriores —————
  console.log("\n6 Declarações anteriores");
  // até esta versão só existia a emissão com assinatura (a migração marca-as como com_assinatura)
  const legacy = await prisma.declaration.findMany({ where: { verificationCode: { not: null }, signedAt: { not: null }, number: { lt: rowU.number } }, orderBy: { number: "asc" } });
  ok("existem declarações anteriores a esta versão na base de ensaio", legacy.length > 0);
  for (const l of legacy) {
    const v = await new Client("anon").req(`/api/verify?codigo=${l.verificationCode}`);
    ok(`${l.number}: código válido, nome completo, hash preservado, «Assinado por»`, v.data.valid === true && v.data.holder === l.subjectName && v.data.sha256 === l.pdfSha256 && v.data.signed === true && v.data.signer === l.signerName, JSON.stringify(v.data).slice(0, 200));
  }

  // ————— 7. Menu do Gestor Financeiro —————
  console.log("\n7 Menu do Gestor Financeiro");
  const finHrefs = navForRole("financeiro").flatMap((g) => g.items.map((i) => i.href));
  const finGroups = navForRole("financeiro").map((g) => g.label);
  ok("grupos: Dashboard, Gestão Financeira, Gestão de Pessoal", JSON.stringify(finGroups) === JSON.stringify(["Dashboard", "Gestão Financeira", "Gestão de Pessoal"]), finGroups.join(", "));
  ok("sem quotas, pagamentos, presencial, comprovativos, contas correntes", ["/painel/quotas", "/painel/pagamentos", "/painel/pagamento-presencial", "/painel/comprovativos", "/painel/conta-corrente"].every((h) => !finHrefs.includes(h)));
  ok("sem outros grupos (fracções, moradores, ocorrências, circulares, reservas)", ["/painel/fraccoes", "/painel/moradores", "/painel/ocorrencias", "/painel/circulares", "/painel/reservas", "/painel/desocupacao"].every((h) => !finHrefs.includes(h)));
  ok("Gestão de Pessoal no menu", finHrefs.includes("/painel/pessoal/trabalhadores") && finHrefs.includes("/painel/pessoal/folhas"));
  ok("Gestão de Pessoal (consulta): trabalhadores e folhas abrem", (await fin.req("/api/staff/workers")).status === 200 && (await fin.req("/api/payroll")).status === 200);
  ok("sem acesso administrativo: não cria trabalhadores nem gere utilizadores", (await fin.req("/api/staff/workers", { method: "POST", json: { name: "Trabalhador Fictício" } })).status === 403 && (await fin.req("/api/users")).status === 403);
  ok("outros perfis mantêm o menu (administrador com pagamentos e quotas)", ["/painel/pagamentos", "/painel/quotas", "/painel/declaracoes"].every((h) => navForRole("administrador").some((g) => g.items.some((i) => i.href === h))));
  ok("gestor mantém Gestão Financeira completa", ["/painel/quotas", "/painel/pagamentos", "/painel/comprovativos", "/painel/conta-corrente"].every((h) => navForRole("gestor").some((g) => g.items.some((i) => i.href === h))));
  void adm;

  // ——— limpeza dos registos auxiliares ———
  await prisma.authSession.deleteMany({ where: { userId: `usr_t${tag}` } });
  await prisma.authToken.deleteMany({ where: { userId: `usr_t${tag}` } });
  await prisma.user.delete({ where: { id: `usr_t${tag}` } });
  await prisma.resident.delete({ where: { id: second.id } });
  await prisma.apartment.delete({ where: { id: emptyApt.id } });
  await prisma.$executeRawUnsafe("UPDATE app_meta SET dataVersion = dataVersion + 1 WHERE id = 1");

  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  process.exit(counts.fail ? 1 : 0);
}

main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
