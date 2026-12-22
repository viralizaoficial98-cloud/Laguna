/**
 * Auto-cadastro com aprovação (pedidos de acesso) — testes de integração numa base de TESTE VAZIA
 * (sem moradores nem fracções; só as contas da gestão). Dados FICTÍCIOS.
 *
 *   # base vazia: migrações + npm run db:seed-users
 *   APP_URL=http://localhost:3200 DATABASE_URL=…/laguna_vazio SMTP_HOST=127.0.0.1 SMTP_PORT=2526 npx next start -p 3200
 *   BASE_URL=http://localhost:3200 DATABASE_URL=…/laguna_vazio SMTP_TEST_PORT=2526 npm run test:acessos
 *
 * O teste liga e desliga um servidor SMTP falso nessa porta (envio falhado → reenvio com sucesso) e lê a
 * ligação de activação da mensagem recebida.
 */
import "dotenv/config";
import net from "node:net";
import { randomBytes } from "node:crypto";
import { prisma } from "@/server/db";
import { initialUsers } from "@/data/users";
import { BASE, Client, activate, counts, ok, pw } from "./helpers";

const SMTP_PORT = Number(process.env.SMTP_TEST_PORT ?? 2526);
const key = () => randomBytes(10).toString("hex");
const tag = Date.now().toString(36);
const mails: { to: string[]; body: string }[] = [];

function fakeSmtp() {
  const server = net.createServer((sock) => {
    let data = false;
    let to: string[] = [];
    let body = "";
    let buf = "";
    sock.write("220 laguna-teste ESMTP\r\n");
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      let i;
      while ((i = buf.indexOf("\r\n")) >= 0) {
        const line = buf.slice(0, i);
        buf = buf.slice(i + 2);
        if (data) {
          if (line === ".") {
            data = false;
            mails.push({ to, body });
            to = [];
            body = "";
            sock.write("250 OK\r\n");
          } else body += line + "\n";
          continue;
        }
        const cmd = line.slice(0, 4).toUpperCase();
        if (cmd === "EHLO" || cmd === "HELO") sock.write("250-laguna-teste\r\n250 OK\r\n");
        else if (cmd === "MAIL" || cmd === "RSET" || cmd === "NOOP") sock.write("250 OK\r\n");
        else if (cmd === "RCPT") {
          to.push(/<([^>]+)>/.exec(line)?.[1] ?? line);
          sock.write("250 OK\r\n");
        } else if (cmd === "DATA") {
          data = true;
          sock.write("354 Fim com .\r\n");
        } else if (cmd === "QUIT") {
          sock.write("221 Adeus\r\n");
          sock.end();
        } else sock.write("502 Não suportado\r\n");
      }
    });
  });
  return new Promise<net.Server>((resolve) => server.listen(SMTP_PORT, "127.0.0.1", () => resolve(server)));
}
/** Ligação de activação contida no e-mail recebido para `email` (quoted-printable descodificado). */
const linkFor = (email: string) => {
  const m = [...mails].reverse().find((x) => x.to.includes(email));
  const body = m?.body.replace(/=\r?\n/g, "").replace(/=3D/g, "=") ?? "";
  return /(\/activar\?token=[^\s]+)/.exec(body)?.[1];
};

async function main() {
  console.log(`Servidor: ${BASE}\n`);
  ok("base de ensaio sem moradores nem fracções (cenário de entrada em funcionamento)", (await prisma.resident.count()) === 0 || process.env.ALLOW_NON_EMPTY === "1", `moradores: ${await prisma.resident.count()}`);
  const C: Record<string, Client> = {};
  for (const u of initialUsers) {
    const p = pw();
    await activate(u.email, p);
    C[u.role] = new Client(u.role);
    ok(`login — ${u.role}`, (await C[u.role].login(u.email, p)).status === 200);
  }
  const [adm, ges, fin, mor, por] = (["administrador", "gestor", "financeiro", "morador", "porteiro"] as const).map((r) => C[r]);
  let ipN = 0;
  const anon = () => new Client("anon");
  const submit = (body: Record<string, unknown>, ip = `10.9.${tag.length}.${++ipN % 250}`) => anon().req("/api/access-requests", { method: "POST", json: body, headers: { "x-forwarded-for": ip } });
  const person = (n: string, extra: Record<string, unknown> = {}) => ({ name: `Morador Fictício ${n}`, email: `ficticio.${n}.${tag}@exemplo.test`, phone: "+244 923 000 000", block: "03", number: "402", relation: "proprietario", notes: "", clientKey: key(), ...extra });

  // ————— 1. Página pública e pedido —————
  console.log("\n1 Pedido público");
  ok("fracções públicas: só bloco e número (base vazia → lista vazia)", JSON.stringify((await anon().req("/api/access-requests/fractions")).data) === JSON.stringify({ blocks: [], fractions: [] }));
  const A = person("a");
  const r1 = await submit(A);
  const CONF = "O seu pedido foi recebido. A administração irá verificar os seus dados e informar quando o acesso estiver disponível.";
  ok("pedido recebido (Pendente) com a confirmação exacta", r1.status === 202 && r1.data.message === CONF, r1.text);
  ok("duplo clique (mesma chave): mesma resposta", (await submit(A)).data.message === CONF);
  ok("novo envio igual (outra chave): mesma resposta", (await submit({ ...A, clientKey: key() })).data.message === CONF);
  const pendA = await prisma.accessRequest.findMany({ where: { email: A.email, status: "pendente" } });
  ok("sem pedidos pendentes duplicados para o mesmo e-mail e fracção", pendA.length === 1);
  const rAcct = await submit(person("x", { email: "nelson.rodrigues@residenciallaguna.ao" }));
  ok("e-mail de uma conta existente: resposta idêntica (não revela contas)", rAcct.status === 202 && rAcct.text === r1.text);
  ok("dados inválidos validados no servidor", (await submit(person("y", { email: "nao-email" }))).status === 400 && (await submit(person("y2", { relation: "visitante" }))).status === 400 && (await submit(person("y3", { name: "Ana" }))).status === 400);
  const before = await prisma.accessRequest.count();
  ok("campo-armadilha preenchido: mesma resposta, nada guardado", (await submit(person("bot", { website: "http://spam" }))).data.message === CONF && (await prisma.accessRequest.count()) === before);
  const ip = `10.250.1.${tag.length}`;
  const statuses: number[] = [];
  for (let i = 0; i < 6; i++) statuses.push((await submit(person(`lim${i}`, { number: String(500 + i) }), ip)).status);
  ok("envios em excesso a partir do mesmo IP são limitados (429)", statuses.slice(0, 5).every((s) => s === 202) && statuses[5] === 429, statuses.join(","));
  ok("pedido pendente não permite entrar", (await anon().login(A.email, "QualquerCoisa-123")).status === 401);
  ok("pedido não cria conta", !(await prisma.user.findUnique({ where: { email: A.email } })));

  // ————— 2. Permissões —————
  console.log("\n2 Permissões no servidor");
  const reqA = pendA[0];
  ok("anónimo não consulta pedidos", (await anon().req("/api/access-requests")).status === 401);
  for (const [l, c] of [["Morador", mor], ["Portaria", por], ["Gestor Financeiro", fin]] as const) {
    ok(`${l}: sem lista, ficha, aprovação nem rejeição`, (await c.req("/api/access-requests")).status === 403 && (await c.req(`/api/access-requests/${reqA.id}`)).status === 403 && (await c.req(`/api/access-requests/${reqA.id}/approve`, { method: "POST", json: {} })).status === 403 && (await c.req(`/api/access-requests/${reqA.id}/reject`, { method: "POST", json: { reason: "teste" } })).status === 403);
  }
  ok("Administrador consulta pedidos", (await adm.req("/api/access-requests?estado=pendente")).status === 200);
  const list = await ges.req("/api/access-requests?estado=pendente");
  ok("Gestor Operacional vê o pedido na lista (Pendente)", ((list.data.requests as { id: string }[]) ?? []).some((x) => x.id === reqA.id));

  // ————— 3. Fracção inexistente → criar e retomar —————
  console.log("\n3 Fracção ainda não cadastrada");
  const noApt = await ges.req(`/api/access-requests/${reqA.id}/approve`, { method: "POST", json: {} });
  ok("aprovação recusada: fracção não cadastrada (pedido continua pendente)", noApt.status === 409 && noApt.data.code === "fraccao_inexistente" && (await prisma.accessRequest.findUnique({ where: { id: reqA.id } }))?.status === "pendente");
  ok("erro registado para resolução", !!(await prisma.accessRequest.findUnique({ where: { id: reqA.id } }))?.lastError);
  const mkAptOnly = (block: string, number: string) => ges.action("saveApartment", { id: `apt_${block}_${number}`, block, number, floor: Number(number[0]), typology: "T2", status: "disponivel", active: true, provisional: false, ownerName: "" });
  // regista o bloco (se ainda não existir) e cria a fracção
  const mkApt = async (block: string, number: string) => {
    if (!(await prisma.block.findUnique({ where: { code: block } }))) await ges.action("saveBlock", { id: `blk_${block}`, code: block, name: `Bloco ${block}`, active: true });
    return mkAptOnly(block, number);
  };
  // cadastro de blocos: a fracção só pode ser criada num bloco registado e activo
  ok("fracção num bloco não registado é recusada", (await mkAptOnly("03", "402")).status === 422);
  ok("gestor regista o Bloco 03", (await ges.action("saveBlock", { id: "blk_03", code: "03", name: "Bloco 03", active: true })).status === 200);
  ok("gestor cria a fracção no cadastro autorizado", (await mkApt("03", "402")).status === 200);
  ok("fracção aparece na lista pública (só bloco/número)", JSON.stringify((await anon().req("/api/access-requests/fractions")).data.fractions) === JSON.stringify([{ block: "03", number: "402" }]));

  // ————— 4. Aprovação com envio falhado e reenvio —————
  console.log("\n4 Aprovação, convite falhado e reenvio");
  const ap = await ges.req(`/api/access-requests/${reqA.id}/approve`, { method: "POST", json: {} });
  ok("pedido retomado e aprovado", ap.status === 200 && ap.data.status === "aprovado", ap.text.slice(0, 200));
  ok("SMTP indisponível: aprovação mantida, estado 'falhou' (activação pendente)", ap.data.inviteStatus === "falhou");
  const userA = await prisma.user.findUniqueOrThrow({ where: { email: A.email } });
  const resA = await prisma.resident.findUniqueOrThrow({ where: { id: userA.residentId! } });
  const holderA = await prisma.activeHolderSlot.findUnique({ where: { apartmentId_role: { apartmentId: "apt_03_402", role: "proprietario" } } });
  ok("conta de Morador pendente de activação, ligada ao cadastro e à fracção", userA.role === "morador" && userA.status === "pendente_activacao" && userA.apartmentId === "apt_03_402" && resA.apartmentId === "apt_03_402" && resA.type === "proprietario");
  ok("vínculo de proprietário e ocupação criados", !!holderA && (await prisma.occupancy.count({ where: { residentId: resA.id, to: null } })) === 1 && (await prisma.apartment.findUnique({ where: { id: "apt_03_402" } }))?.residentId === resA.id);
  const detA = await ges.req(`/api/access-requests/${reqA.id}`);
  ok("gestor vê o estado do convite e quem aprovou", (detA.data.request as { inviteStatus: string; reviewedBy: string }).inviteStatus === "falhou" && (detA.data.request as { reviewedBy: string }).reviewedBy === "Nelson Rodrigues");
  ok("conta pendente não permite entrar", (await anon().login(A.email, "QualquerCoisa-123")).status === 401);
  const smtp = await fakeSmtp();
  const re = await ges.req(`/api/access-requests/${reqA.id}/invite`, { method: "POST", json: {} });
  ok("SMTP disponível: convite reenviado", re.status === 200 && re.data.inviteStatus === "enviado", re.text);
  const linkA = linkFor(A.email);
  ok("convite recebido no e-mail aprovado com ligação de activação", !!linkA);

  // ————— 5. Activação e acesso só à fracção —————
  console.log("\n5 Activação da conta");
  const token = decodeURIComponent(linkA!.split("token=")[1]);
  const pwA = pw();
  ok("morador define a própria palavra-passe (ligação de utilização única)", (await anon().req("/api/auth/reset", { method: "POST", json: { token, password: pwA } })).status === 200);
  ok("ligação não pode ser reutilizada", (await anon().req("/api/auth/reset", { method: "POST", json: { token, password: pw() } })).status === 400);
  const morA = new Client("morA");
  ok("morador entra na área restrita", (await morA.login(A.email, pwA)).status === 200);
  const me = (await morA.req("/api/auth/me")).data as { session?: { role: string; residentId: string } };
  ok("sessão de Morador da fracção correcta", me.session?.role === "morador" && me.session?.residentId === resA.id);
  const sA = await morA.state();
  ok("só vê o seu cadastro, as suas quotas e pagamentos", (sA.residents as unknown as { id: string }[]).length === 1 && (sA.quotas as unknown as { apartmentId: string }[]).every((q) => q.apartmentId === "apt_03_402") && (sA.payments as unknown as { apartmentId: string }[]).every((p) => p.apartmentId === "apt_03_402"));
  ok("sem acesso a pedidos de acesso nem a dados internos", (await morA.req("/api/access-requests")).status === 403 && (sA.expenses as unknown[]).length === 0 && (sA.audit as unknown[]).length === 0);
  ok("estado do convite passa a 'activada'", ((await ges.req(`/api/access-requests/${reqA.id}`)).data.request as { inviteStatus: string }).inviteStatus === "activada");

  // ————— 6. E-mail corrigido + aprovações simultâneas —————
  console.log("\n6 E-mail corrigido e aprovações simultâneas");
  const B = person("b", { number: "401", relation: "inquilino", email: `ficticio.b.${tag}@exemplo-erro.test` });
  await submit(B);
  const reqB = await prisma.accessRequest.findFirstOrThrow({ where: { email: B.email } });
  const fixed = `ficticio.b.${tag}@exemplo.test`;
  ok("gestor corrige o e-mail", (await ges.req(`/api/access-requests/${reqB.id}`, { method: "PATCH", json: { email: fixed } })).status === 200);
  await mkApt("03", "401");
  const [x1, x2, x3] = await Promise.all([ges.req(`/api/access-requests/${reqB.id}/approve`, { method: "POST", json: {} }), adm.req(`/api/access-requests/${reqB.id}/approve`, { method: "POST", json: {} }), ges.req(`/api/access-requests/${reqB.id}/approve`, { method: "POST", json: {} })]);
  const already = [x1, x2, x3].filter((x) => x.data.already === true).length;
  ok("duas aprovações simultâneas + clique repetido: um único resultado", [x1, x2, x3].every((x) => x.status === 200) && already === 2, [x1, x2, x3].map((x) => `${x.status}:${x.data.already}`).join(" "));
  ok("uma só conta, um só cadastro, um só vínculo", (await prisma.user.count({ where: { email: fixed } })) === 1 && (await prisma.resident.count({ where: { email: fixed } })) === 1 && (await prisma.fractionHolder.count({ where: { apartmentId: "apt_03_401", role: "inquilino", active: true } })) === 1);
  ok("convite enviado para o e-mail corrigido (não para o original)", !!linkFor(fixed) && !linkFor(B.email));
  ok("vínculo de inquilino confirmado", (await prisma.resident.findFirstOrThrow({ where: { email: fixed } })).type === "inquilino");

  // ————— 7. Rejeição —————
  console.log("\n7 Rejeição");
  const Cq = person("c", { number: "999" });
  await submit(Cq);
  const reqC = await prisma.accessRequest.findFirstOrThrow({ where: { email: Cq.email } });
  ok("rejeitar exige motivo", (await ges.req(`/api/access-requests/${reqC.id}/reject`, { method: "POST", json: { reason: "" } })).status === 400);
  ok("pedido rejeitado com motivo registado", (await ges.req(`/api/access-requests/${reqC.id}/reject`, { method: "POST", json: { reason: "Fracção inexistente no condomínio (teste)" } })).status === 200 && (await prisma.accessRequest.findUnique({ where: { id: reqC.id } }))?.rejectReason?.includes("teste") === true);
  ok("pedido rejeitado não permite entrar nem ser aprovado", (await anon().login(Cq.email, "QualquerCoisa-123")).status === 401 && (await ges.req(`/api/access-requests/${reqC.id}/approve`, { method: "POST", json: {} })).status === 409);

  // ————— 8. Reaproveitar cadastro / conta existentes —————
  console.log("\n8 Cadastro e conta existentes (sem duplicação)");
  await mkApt("05", "101");
  const resEmail = `ficticio.d.${tag}@exemplo.test`;
  ok("cadastro de morador existente (sem conta)", (await ges.action("saveResident", { id: `res_d_${tag}`, name: "Morador Fictício D", email: resEmail, phone: "923000001", documentId: "", apartmentId: "apt_05_101", type: "proprietario", status: "activo", since: "2026-01-01", dependents: [] })).status === 200);
  await submit(person("d", { email: resEmail, number: "101", block: "05" }));
  const reqD = await prisma.accessRequest.findFirstOrThrow({ where: { email: resEmail } });
  const amb = await ges.req(`/api/access-requests/${reqD.id}/approve`, { method: "POST", json: {} });
  ok("associação ambígua: pede confirmação antes de avançar", amb.status === 409 && amb.data.code === "cadastro_ambiguo");
  const okD = await ges.req(`/api/access-requests/${reqD.id}/approve`, { method: "POST", json: { residentChoice: `res_d_${tag}`, partyChoice: "novo" } });
  ok("cadastro reaproveitado após confirmação", okD.status === 200, okD.text.slice(0, 200));
  ok("sem duplicar o morador", (await prisma.resident.count({ where: { email: resEmail } })) === 1 && (await prisma.user.findUniqueOrThrow({ where: { email: resEmail } })).residentId === `res_d_${tag}`);
  await mkApt("06", "201");
  const acctEmail = `ficticio.e.${tag}@exemplo.test`;
  const mk = await adm.req("/api/users", { method: "POST", json: { name: "Morador Fictício E", email: acctEmail, role: "morador", apartmentId: "apt_06_201" } });
  ok("conta de Morador existente (criada na Gestão de Utilizadores)", mk.status === 201 || mk.status === 200, mk.text.slice(0, 160));
  await submit(person("e", { email: acctEmail, block: "06", number: "201" }));
  const reqE = await prisma.accessRequest.findFirstOrThrow({ where: { email: acctEmail } });
  const ambE = await ges.req(`/api/access-requests/${reqE.id}/approve`, { method: "POST", json: {} });
  ok("conta existente com o mesmo e-mail: confirmação obrigatória", ambE.status === 409 && ambE.data.code === "conta_existente");
  const u = await prisma.user.findUniqueOrThrow({ where: { email: acctEmail } });
  const okE = await ges.req(`/api/access-requests/${reqE.id}/approve`, { method: "POST", json: { userChoice: u.id, residentChoice: u.residentId, partyChoice: "novo" } });
  ok("conta reaproveitada, sem duplicação", okE.status === 200 && (await prisma.user.count({ where: { email: acctEmail } })) === 1 && (await prisma.resident.count({ where: { email: acctEmail } })) === 1, okE.text.slice(0, 200));
  const again = await ges.req(`/api/access-requests/${reqE.id}/approve`, { method: "POST", json: { userChoice: u.id, residentChoice: u.residentId, partyChoice: "novo" } });
  ok("repetir a aprovação devolve o mesmo resultado", again.status === 200 && again.data.already === true && (await prisma.fractionHolder.count({ where: { apartmentId: "apt_06_201", active: true } })) === 1);
  const audit = await prisma.auditEntry.findMany({ where: { entity: "access_request" } });
  ok("decisões registadas (quem, quando, decisão)", audit.some((x) => x.action === "Pedido de acesso aprovado" && x.by === "Nelson Rodrigues") && audit.some((x) => x.action === "Pedido de acesso rejeitado"));

  smtp.close();
  console.log(`\n${counts.pass} passaram · ${counts.fail} falharam`);
  await prisma.$disconnect();
  if (counts.fail) process.exit(1);
}
main().catch(async (e) => {
  console.error(e);
  await prisma.$disconnect();
  process.exit(1);
});
