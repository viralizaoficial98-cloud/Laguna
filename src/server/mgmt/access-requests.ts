/**
 * AUTO-CADASTRO COM APROVAÇÃO — pedidos de acesso submetidos em /login → "Solicitar acesso".
 *
 * Público (sem sessão):
 *  - valida os dados no servidor e guarda o pedido como "pendente"; nunca cria conta nem dá acesso;
 *  - resposta SEMPRE igual (não revela se o e-mail já tem conta nem se o pedido já existia);
 *  - sem pedidos pendentes duplicados para o mesmo e-mail + fracção (`pendingKey` único na base de dados) e
 *    sem duplicados por duplo clique (`clientKey` único); limite de envios por IP e por e-mail.
 *
 * Gestão (permissão `access.requests` — os mesmos perfis que gerem moradores), verificada no servidor:
 *  - lista/ficha, correcção dos dados, associação da fracção, reaproveitamento de cadastros/contas
 *    existentes (com confirmação explícita quando a associação é ambígua), aprovação e rejeição;
 *  - a aprovação corre numa única transacção com o trinco de escrita: morador (cadastro), ocupação, titular
 *    (proprietário/inquilino) e conta de Morador são criados/associados em conjunto — se uma etapa falha,
 *    nada fica a meio e o pedido continua pendente com o erro registado; aprovações simultâneas ou cliques
 *    repetidos devolvem o mesmo resultado (uma só conta e um só vínculo);
 *  - convite: reutiliza a ligação de activação de utilização única (72 h) e o envio por e-mail existentes;
 *    a falha do envio não desfaz a aprovação — o estado fica visível e o convite pode ser reenviado.
 */
import type { Session } from "@/types";
import type { Tx } from "../db";
import { prisma } from "../db";
import { ActionError } from "../errors";
import { issueToken } from "../auth";
import { mailEnabled, sendMail } from "../mailer";
import { bumpVersion } from "../state";
import { assignHolderTx, type HolderRole } from "./holders";
import { auditLog, cleanText, mid, normalizeName, requirePerm, withWrite } from "./common";

export const CONFIRMATION = "O seu pedido foi recebido. A administração irá verificar os seus dados e informar quando o acesso estiver disponível.";
const RELATIONS: HolderRole[] = ["proprietario", "inquilino"];
export const RELATION_LABEL: Record<HolderRole, string> = { proprietario: "Proprietário residente", inquilino: "Inquilino" };
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;
const LIMITS = { ipPer15min: 5, ipPerDay: 20, emailPerDay: 3 };

type Hist = { at: string; by: string; text: string }[];
const hist = (raw: string | null | undefined): Hist => {
  try {
    return raw ? (JSON.parse(raw) as Hist) : [];
  } catch {
    return [];
  }
};
const pushHist = (raw: string | null | undefined, by: string, text: string) => JSON.stringify([...hist(raw), { at: new Date().toISOString(), by, text }]);

export interface RequestFields {
  name?: string;
  email?: string;
  phone?: string;
  block?: string;
  number?: string;
  relation?: string;
  notes?: string | null;
}

/** Validação e normalização (servidor). Mensagens só sobre o formato — nunca sobre contas existentes. */
export function cleanRequest(i: RequestFields, partial = false) {
  const out: { name?: string; email?: string; phone?: string; block?: string; number?: string; relation?: HolderRole; notes?: string | null } = {};
  if (!partial || i.name !== undefined) {
    const name = cleanText(i.name).slice(0, 160);
    if (name.length < 5 || name.split(" ").filter((p) => p.length > 1).length < 2) throw new ActionError("Indique o nome completo (nome e apelido).", 400);
    out.name = name;
  }
  if (!partial || i.email !== undefined) {
    const email = cleanText(i.email).toLowerCase().slice(0, 190);
    if (!EMAIL_RE.test(email)) throw new ActionError("Indique um e-mail válido.", 400);
    out.email = email;
  }
  if (!partial || i.phone !== undefined) {
    const raw = cleanText(i.phone);
    const digits = raw.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15 || /[^\d\s+().-]/.test(raw)) throw new ActionError("Indique um telefone válido (9 a 15 dígitos).", 400);
    out.phone = (raw.trim().startsWith("+") ? "+" : "") + digits;
  }
  if (!partial || i.block !== undefined) {
    const b = cleanText(i.block).replace(/^bloco\s*/i, "").toUpperCase();
    if (!/^[0-9A-Z]{1,4}$/.test(b) || /^0+$/.test(b)) throw new ActionError("Indique o bloco (ex.: 03).", 400);
    // "3" → "03" (códigos numéricos de um dígito seguem a numeração do cadastro); os restantes mantêm-se
    out.block = /^\d$/.test(b) ? b.padStart(2, "0") : b;
  }
  if (!partial || i.number !== undefined) {
    const n = cleanText(i.number).toUpperCase().replace(/\s+/g, "");
    if (!/^[0-9A-Z-]{1,8}$/.test(n)) throw new ActionError("Indique o número da fracção (ex.: 201).", 400);
    out.number = n;
  }
  if (!partial || i.relation !== undefined) {
    if (!RELATIONS.includes(i.relation as HolderRole)) throw new ActionError("Indique o tipo de vínculo (proprietário residente ou inquilino).", 400);
    out.relation = i.relation as HolderRole;
  }
  if (i.notes !== undefined) out.notes = i.notes ? cleanText(i.notes).slice(0, 1000) || null : null;
  return out;
}

const pendingKeyOf = (email: string, block: string, number: string) => `${email}|${block}|${number}`;

// ————————————————————————— Público —————————————————————————

/** Fracções do cadastro para facilitar a selecção — apenas bloco e número (sem nomes, ocupação ou dívidas). */
export async function publicFractions() {
  const rows = await prisma.apartment.findMany({ where: { active: true }, select: { block: true, number: true }, orderBy: [{ block: "asc" }, { number: "asc" }] });
  return rows;
}

/** Público: códigos dos blocos activos do cadastro (para o selector do pedido de acesso). */
export async function publicBlocks() {
  const rows = await prisma.block.findMany({ where: { active: true }, select: { code: true }, orderBy: { code: "asc" } });
  return rows.map((r) => r.code);
}

export async function submitAccessRequest(input: RequestFields & { clientKey?: string; website?: string }, rawIp: string | null) {
  // sem IP identificável, todos os pedidos partilham o mesmo contador (o limite continua a aplicar-se)
  const ip = rawIp ?? "desconhecido";
  // armadilha para robôs: campo invisível preenchido → mesma resposta, nada é guardado
  if (input.website) return { message: CONFIRMATION };
  const d = cleanRequest(input) as Required<ReturnType<typeof cleanRequest>>;
  const clientKey = input.clientKey && /^[a-z0-9]{8,64}$/i.test(input.clientKey) ? input.clientKey : null;
  const now = Date.now();
  const [m15, day] = await Promise.all([
    prisma.accessRequest.count({ where: { ip, createdAt: { gte: new Date(now - 15 * 60_000) } } }),
    prisma.accessRequest.count({ where: { ip, createdAt: { gte: new Date(now - 24 * 3600_000) } } }),
  ]);
  if (m15 >= LIMITS.ipPer15min || day >= LIMITS.ipPerDay) throw new ActionError("Foram enviados demasiados pedidos a partir desta ligação. Tente novamente mais tarde.", 429);
  // limite por e-mail: excedido → mesma confirmação, sem guardar (não revela nada)
  if ((await prisma.accessRequest.count({ where: { email: d.email, createdAt: { gte: new Date(now - 24 * 3600_000) } } })) >= LIMITS.emailPerDay) return { message: CONFIRMATION };
  const apt = await prisma.apartment.findUnique({ where: { block_number: { block: d.block, number: d.number } } });
  const id = mid("acr");
  try {
    await withWrite(async (tx) => {
      await tx.accessRequest.create({
        data: {
          id,
          name: d.name,
          email: d.email,
          phone: d.phone,
          block: d.block,
          number: d.number,
          apartmentId: apt?.active ? apt.id : null,
          relation: d.relation,
          notes: d.notes ?? null,
          status: "pendente",
          pendingKey: pendingKeyOf(d.email, d.block, d.number),
          clientKey,
          submitted: JSON.stringify(d),
          ip,
          history: pushHist(null, "Requerente", `Pedido submetido (${apt?.active ? "fracção encontrada no cadastro" : "fracção não cadastrada"}).`),
        },
      });
      await tx.notification.create({
        data: { id: `ntf_${id}`, title: "Novo pedido de acesso", body: `Bloco ${d.block} · ${d.number} — ${RELATION_LABEL[d.relation]}`, at: new Date(), read: false, roles: JSON.stringify(["gestor", "administrador"]), href: `/painel/pedidos-acesso?id=${id}` },
      });
    });
  } catch (e) {
    // pedido pendente igual (e-mail + fracção) ou duplo clique: mesma resposta, sem duplicar
    if ((e as { code?: string })?.code === "P2002") return { message: CONFIRMATION };
    throw e;
  }
  return { message: CONFIRMATION };
}

// ————————————————————————— Gestão —————————————————————————

async function userFor(userId: string | null) {
  return userId ? prisma.user.findUnique({ where: { id: userId } }) : null;
}

/** Estado do convite (a activação é lida da própria conta). */
async function inviteStateOf(r: { userId: string | null; inviteStatus: string | null }) {
  const u = await userFor(r.userId);
  if (u?.status === "activo" && u.passwordHash) return "activada";
  return r.inviteStatus ?? null;
}

export async function listAccessRequests(sess: Session, status?: string) {
  requirePerm(sess, "access.requests");
  const where = status && ["pendente", "aprovado", "rejeitado"].includes(status) ? { status } : {};
  const rows = await prisma.accessRequest.findMany({ where, orderBy: { createdAt: "desc" }, take: 500 });
  const counts = await prisma.accessRequest.groupBy({ by: ["status"], _count: true });
  return {
    requests: await Promise.all(
      rows.map(async (r) => ({ id: r.id, name: r.name, email: r.email, block: r.block, number: r.number, relation: r.relation, status: r.status, createdAt: r.createdAt.toISOString(), apartmentId: r.apartmentId, inviteStatus: await inviteStateOf(r), lastError: r.lastError ?? undefined })),
    ),
    counts: Object.fromEntries(counts.map((c) => [c.status, c._count])),
  };
}

export async function getAccessRequest(sess: Session, id: string) {
  requirePerm(sess, "access.requests");
  const r = await prisma.accessRequest.findUnique({ where: { id } });
  if (!r) throw new ActionError("Pedido inexistente.", 404);
  const apt = r.apartmentId ? await prisma.apartment.findUnique({ where: { id: r.apartmentId } }) : await prisma.apartment.findUnique({ where: { block_number: { block: r.block, number: r.number } } });
  const occupant = apt?.residentId ? await prisma.resident.findUnique({ where: { id: apt.residentId } }) : null;
  const norm = normalizeName(r.name);
  const [user, residentsByEmail, partiesRaw, slot] = await Promise.all([
    prisma.user.findUnique({ where: { email: r.email } }),
    prisma.resident.findMany({ where: { email: r.email }, take: 10 }),
    prisma.party.findMany({ where: { archived: false, OR: [{ email: r.email }, { normalizedName: norm }] }, take: 10 }),
    apt ? prisma.activeHolderSlot.findUnique({ where: { apartmentId_role: { apartmentId: apt.id, role: r.relation } } }) : null,
  ]);
  const holder = slot ? await prisma.fractionHolder.findUnique({ where: { id: slot.holderId }, include: { party: true } }) : null;
  const residents = new Map<string, NonNullable<typeof occupant>>();
  for (const x of [occupant, ...residentsByEmail]) if (x) residents.set(x.id, x);
  if (user?.residentId && !residents.has(user.residentId)) {
    const ur = await prisma.resident.findUnique({ where: { id: user.residentId } });
    if (ur) residents.set(ur.id, ur);
  }
  const usersOfResidents = await prisma.user.findMany({ where: { residentId: { in: [...residents.keys()] } }, select: { id: true, email: true, residentId: true, status: true } });
  const parties = new Map(partiesRaw.map((p) => [p.id, p]));
  if (holder?.party) parties.set(holder.party.id, holder.party);
  return {
    request: {
      id: r.id,
      name: r.name,
      email: r.email,
      phone: r.phone,
      block: r.block,
      number: r.number,
      relation: r.relation,
      notes: r.notes ?? undefined,
      status: r.status,
      apartmentId: apt?.id ?? null,
      createdAt: r.createdAt.toISOString(),
      reviewedBy: r.reviewedBy ?? undefined,
      reviewedAt: r.reviewedAt?.toISOString(),
      rejectReason: r.rejectReason ?? undefined,
      residentId: r.residentId ?? undefined,
      userId: r.userId ?? undefined,
      inviteStatus: await inviteStateOf(r),
      inviteSentAt: r.inviteSentAt?.toISOString(),
      inviteError: r.inviteError ?? undefined,
      lastError: r.lastError ?? undefined,
      submitted: JSON.parse(r.submitted) as Record<string, string>,
      history: hist(r.history),
    },
    apartment: apt ? { id: apt.id, block: apt.block, number: apt.number, active: apt.active, occupant: occupant ? { id: occupant.id, name: occupant.name } : null, holder: holder ? { partyId: holder.partyId, name: holder.party.name, role: holder.role } : null } : null,
    candidates: {
      user: user ? { id: user.id, name: user.name, email: user.email, role: user.role, status: user.status, residentId: user.residentId } : null,
      residents: [...residents.values()].map((x) => ({ id: x.id, name: x.name, email: x.email, apartmentId: x.apartmentId, status: x.status, isOccupant: x.id === occupant?.id, accountEmail: usersOfResidents.find((u) => u.residentId === x.id)?.email })),
      parties: [...parties.values()].map((p) => ({ id: p.id, name: p.name, email: p.email, isHolder: p.id === holder?.partyId })),
    },
  };
}

/** Correcção dos dados (apenas pedidos pendentes). Fica no histórico; os dados originais são preservados. */
export async function updateAccessRequest(sess: Session, id: string, input: RequestFields & { apartmentId?: string | null }) {
  requirePerm(sess, "access.requests");
  const d = cleanRequest(input, true);
  return withWrite(async (tx) => {
    const r = await tx.accessRequest.findUnique({ where: { id } });
    if (!r) throw new ActionError("Pedido inexistente.", 404);
    if (r.status !== "pendente") throw new ActionError("Só é possível corrigir pedidos pendentes.", 409);
    let apartmentId = r.apartmentId;
    if (input.apartmentId !== undefined) {
      if (input.apartmentId) {
        const apt = await tx.apartment.findUnique({ where: { id: input.apartmentId } });
        if (!apt || !apt.active) throw new ActionError("Fracção inexistente ou desactivada.", 400);
        apartmentId = apt.id;
        d.block = apt.block;
        d.number = apt.number;
      } else apartmentId = null;
    }
    const next = { ...r, ...d, apartmentId };
    const changed = (["name", "email", "phone", "block", "number", "relation", "notes", "apartmentId"] as const).filter((k) => String(next[k] ?? "") !== String(r[k] ?? ""));
    if (!changed.length) return { id, changed };
    try {
      await tx.accessRequest.update({
        where: { id },
        data: { ...d, apartmentId, pendingKey: pendingKeyOf(next.email, next.block, next.number), history: pushHist(r.history, sess.name, `Dados corrigidos: ${changed.join(", ")}.`) },
      });
    } catch (e) {
      if ((e as { code?: string })?.code === "P2002") throw new ActionError("Já existe outro pedido pendente para este e-mail e fracção.", 409);
      throw e;
    }
    await auditLog(tx, sess, "Pedido de acesso corrigido", "access_request", id, changed.join(", "));
    return { id, changed };
  }, { bump: false });
}

export interface ApproveInput {
  apartmentId?: string;
  relation?: string;
  /** id do morador a reaproveitar, ou "novo" para criar um registo novo */
  residentChoice?: string;
  /** id da conta a reaproveitar (conta existente com o mesmo e-mail) */
  userChoice?: string;
  /** id do titular (pessoa) a reaproveitar, ou "novo" */
  partyChoice?: string;
  /** confirma a substituição do proprietário/inquilino activo da fracção */
  replaceHolder?: boolean;
}

/** Erro de decisão: a gestão tem de confirmar a associação antes de avançar (409 + código). */
const needs = (code: string, message: string, extra: Record<string, unknown> = {}) => new ActionError(message, 409, { code, ...extra });

async function approveTx(tx: Tx, sess: Session, id: string, a: ApproveInput) {
  const r = await tx.accessRequest.findUnique({ where: { id } });
  if (!r) throw new ActionError("Pedido inexistente.", 404);
  if (r.status === "aprovado") return { already: true as const, r };
  if (r.status === "rejeitado") throw new ActionError("O pedido foi rejeitado — não pode ser aprovado.", 409);
  const relation = (a.relation ?? r.relation) as HolderRole;
  if (!RELATIONS.includes(relation)) throw new ActionError("Tipo de vínculo inválido.", 400);
  const apartmentId = a.apartmentId ?? r.apartmentId;
  const apt = apartmentId ? await tx.apartment.findUnique({ where: { id: apartmentId } }) : await tx.apartment.findUnique({ where: { block_number: { block: r.block, number: r.number } } });
  if (!apt || !apt.active) throw needs("fraccao_inexistente", `A fracção Bloco ${r.block} · ${r.number} não está cadastrada (ou está desactivada). Crie-a em "Fracções / apartamentos" (e o bloco em "Blocos", se necessário) e retome este pedido.`, { block: r.block, number: r.number });

  // 1) conta existente com o mesmo e-mail
  const existingUser = await tx.user.findUnique({ where: { email: r.email } });
  if (existingUser) {
    if (a.userChoice !== existingUser.id) throw needs("conta_existente", `Já existe uma conta com o e-mail ${r.email} (${existingUser.name}). Confirme que pertence à mesma pessoa para a reaproveitar, ou corrija o e-mail do pedido.`, { userId: existingUser.id });
    if (existingUser.role !== "morador") throw new ActionError("A conta com este e-mail pertence a um perfil de gestão — não pode ser associada como Morador.", 409);
    if (existingUser.status === "inactivo" || existingUser.status === "bloqueado") throw new ActionError("A conta existente está inactiva ou bloqueada — reactive-a em Gestão de Utilizadores antes de aprovar.", 409);
  }

  // 2) cadastro do morador (residente da fracção)
  const occupant = apt.residentId ? await tx.resident.findUnique({ where: { id: apt.residentId } }) : null;
  const byEmail = await tx.resident.findMany({ where: { email: r.email } });
  const candidates = new Map<string, (typeof byEmail)[number]>();
  for (const x of [occupant, ...byEmail]) if (x) candidates.set(x.id, x);
  if (existingUser?.residentId && !candidates.has(existingUser.residentId)) {
    const ur = await tx.resident.findUnique({ where: { id: existingUser.residentId } });
    if (ur) candidates.set(ur.id, ur);
  }
  if (candidates.size && !a.residentChoice)
    throw needs("cadastro_ambiguo", "Existe cadastro de morador que pode ser da mesma pessoa. Escolha reaproveitá-lo ou criar um registo novo.", { residents: [...candidates.values()].map((x) => ({ id: x.id, name: x.name })) });
  const today = new Date(new Date().toISOString().slice(0, 10) + "T00:00:00.000Z");
  let residentId: string;
  if (a.residentChoice && a.residentChoice !== "novo") {
    const res = candidates.get(a.residentChoice);
    if (!res) throw new ActionError("O cadastro escolhido não é um candidato deste pedido.", 400);
    if (res.apartmentId && res.apartmentId !== apt.id) throw new ActionError("O cadastro escolhido está associado a outra fracção — trate primeiro essa associação.", 409);
    if (occupant && occupant.id !== res.id) throw new ActionError(`A fracção tem outro morador activo (${occupant.name}).`, 409);
    residentId = res.id;
    await tx.resident.update({ where: { id: res.id }, data: { apartmentId: apt.id, type: relation, status: "activo", email: res.email || r.email, phone: res.phone || r.phone } });
    if (!occupant) {
      await tx.apartment.update({ where: { id: apt.id }, data: { residentId: res.id, status: "ocupado" } });
      if (!(await tx.occupancy.findFirst({ where: { apartmentId: apt.id, residentId: res.id, to: null } }))) await tx.occupancy.create({ data: { id: mid("occ"), apartmentId: apt.id, residentId: res.id, residentName: res.name, from: today } });
    }
  } else {
    if (occupant) throw needs("fraccao_ocupada", `A fracção tem outro morador activo (${occupant.name}). Se for a mesma pessoa, reaproveite o cadastro; caso contrário, actualize o cadastro da fracção (desocupação) antes de aprovar.`, { occupant: { id: occupant.id, name: occupant.name } });
    residentId = mid("res");
    await tx.resident.create({ data: { id: residentId, name: r.name, email: r.email, phone: r.phone, documentId: "", apartmentId: apt.id, type: relation, status: "activo", since: today, dependents: "[]", notes: `Registo criado pela aprovação do pedido de acesso ${r.id}.` } });
    await tx.apartment.update({ where: { id: apt.id }, data: { residentId, status: "ocupado" } });
    await tx.occupancy.create({ data: { id: `occ_${residentId}`, apartmentId: apt.id, residentId, residentName: r.name, from: today } });
  }

  // 3) vínculo: titular (proprietário residente / inquilino) da fracção
  const slot = await tx.activeHolderSlot.findUnique({ where: { apartmentId_role: { apartmentId: apt.id, role: relation } } });
  const currentHolder = slot ? await tx.fractionHolder.findUnique({ where: { id: slot.holderId }, include: { party: true } }) : null;
  const partyCandidates = await tx.party.findMany({ where: { archived: false, OR: [{ email: r.email }, { normalizedName: normalizeName(r.name) }, { residentId }] } });
  if (currentHolder && !partyCandidates.some((p) => p.id === currentHolder.partyId)) partyCandidates.push(currentHolder.party);
  if (partyCandidates.length && !a.partyChoice)
    throw needs("titular_ambiguo", "Existe um registo de titular (proprietário/inquilino) que pode ser da mesma pessoa. Escolha reaproveitá-lo ou criar um novo.", { parties: partyCandidates.map((p) => ({ id: p.id, name: p.name })) });
  let partyId: string;
  if (a.partyChoice && a.partyChoice !== "novo") {
    const p = partyCandidates.find((x) => x.id === a.partyChoice);
    if (!p) throw new ActionError("O titular escolhido não é um candidato deste pedido.", 400);
    partyId = p.id;
    await tx.party.update({ where: { id: p.id }, data: { residentId, email: p.email ?? r.email, phone: p.phone ?? r.phone } });
  } else {
    partyId = mid("pty");
    await tx.party.create({ data: { id: partyId, name: r.name, normalizedName: normalizeName(r.name), kind: "pessoa", email: r.email, phone: r.phone, residentId, source: JSON.stringify({ accessRequest: r.id }), createdBy: sess.name } });
  }
  if (currentHolder && currentHolder.partyId !== partyId && !a.replaceHolder)
    throw needs("titular_activo", `A fracção já tem ${relation === "proprietario" ? "proprietário" : "inquilino"} activo (${currentHolder.party.name}). Confirme a substituição para avançar.`, { holder: currentHolder.party.name });
  await assignHolderTx(tx, sess, { apartmentId: apt.id, role: relation, partyId, from: today.toISOString().slice(0, 10), source: "pedido de acesso" });

  // 4) conta de Morador (pendente de activação)
  const title = `Morador · Bloco ${apt.block} · ${apt.number}`;
  let userId: string;
  const residentUser = await tx.user.findUnique({ where: { residentId } });
  if (residentUser && residentUser.id !== existingUser?.id)
    throw needs("morador_com_conta", `O morador escolhido já tem conta (${residentUser.email}). Reaproveite essa conta corrigindo o e-mail do pedido, ou escolha outro cadastro.`, { userId: residentUser.id });
  if (existingUser) {
    if (existingUser.residentId && existingUser.residentId !== residentId) throw new ActionError("A conta existente está associada a outro morador — trate primeiro essa associação.", 409);
    userId = existingUser.id;
    await tx.user.update({ where: { id: existingUser.id }, data: { residentId, apartmentId: apt.id, block: apt.block, title, phone: existingUser.phone ?? r.phone } });
    await tx.userAuditLog.create({ data: { actorId: sess.userId, actorName: sess.name, targetId: userId, targetName: existingUser.name, action: "conta_associada_pedido", after: JSON.stringify({ residentId, apartmentId: apt.id, request: r.id }) } });
  } else {
    userId = mid("usr");
    await tx.user.create({ data: { id: userId, name: r.name, email: r.email, role: "morador", title, status: "pendente_activacao", residentId, apartmentId: apt.id, block: apt.block, phone: r.phone, createdBy: sess.userId } });
    await tx.userAuditLog.create({ data: { actorId: sess.userId, actorName: sess.name, targetId: userId, targetName: r.name, action: "conta_criada", after: JSON.stringify({ role: "morador", status: "pendente_activacao", apartmentId: apt.id, request: r.id }) } });
  }

  const reuse = [a.residentChoice && a.residentChoice !== "novo" ? "cadastro reaproveitado" : "cadastro criado", a.partyChoice && a.partyChoice !== "novo" ? "titular reaproveitado" : "titular criado", existingUser ? "conta reaproveitada" : "conta criada"].join(" · ");
  const updated = await tx.accessRequest.update({
    where: { id },
    data: {
      status: "aprovado",
      pendingKey: null,
      apartmentId: apt.id,
      block: apt.block,
      number: apt.number,
      relation,
      reviewedBy: sess.name,
      reviewedById: sess.userId,
      reviewedAt: new Date(),
      residentId,
      partyId,
      userId,
      inviteStatus: "nao_enviado",
      lastError: null,
      history: pushHist(r.history, sess.name, `Aprovado — Bloco ${apt.block} · ${apt.number} · ${RELATION_LABEL[relation]} (${reuse}).`),
    },
  });
  await auditLog(tx, sess, "Pedido de acesso aprovado", "access_request", id, `Bloco ${apt.block} · ${apt.number} · ${relation} · ${reuse}`);
  await bumpVersion(tx);
  return { already: false as const, r: updated };
}

export async function approveAccessRequest(sess: Session, id: string, a: ApproveInput, base: string) {
  requirePerm(sess, "access.requests");
  let result: Awaited<ReturnType<typeof approveTx>>;
  try {
    // trinco de escrita global: aprovações simultâneas são serializadas; a segunda vê o pedido já aprovado
    result = await withWrite((tx) => approveTx(tx, sess, id, a), { bump: false });
  } catch (e) {
    const msg = e instanceof Error ? e.message.slice(0, 480) : "Erro";
    await prisma.accessRequest.updateMany({ where: { id, status: "pendente" }, data: { lastError: msg } }).catch(() => undefined);
    throw e;
  }
  if (result.already) return { already: true, status: "aprovado", reviewedBy: result.r.reviewedBy, userId: result.r.userId, inviteStatus: await inviteStateOf(result.r) };
  const invite = await sendInvite(sess, id, base).catch((e) => ({ inviteStatus: "falhou", error: e instanceof Error ? e.message : String(e) }));
  return { already: false, status: "aprovado", userId: result.r.userId, residentId: result.r.residentId, ...invite };
}

export async function rejectAccessRequest(sess: Session, id: string, reason: string) {
  requirePerm(sess, "access.requests");
  const why = cleanText(reason).slice(0, 1000);
  if (why.length < 3) throw new ActionError("Indique o motivo da rejeição.", 400);
  return withWrite(async (tx) => {
    const r = await tx.accessRequest.findUnique({ where: { id } });
    if (!r) throw new ActionError("Pedido inexistente.", 404);
    if (r.status === "rejeitado") return { already: true, status: "rejeitado" };
    if (r.status === "aprovado") throw new ActionError("O pedido já foi aprovado.", 409);
    await tx.accessRequest.update({ where: { id }, data: { status: "rejeitado", pendingKey: null, rejectReason: why, reviewedBy: sess.name, reviewedById: sess.userId, reviewedAt: new Date(), history: pushHist(r.history, sess.name, `Rejeitado: ${why}`) } });
    await auditLog(tx, sess, "Pedido de acesso rejeitado", "access_request", id, why);
    return { already: false, status: "rejeitado" };
  }, { bump: false });
}

/**
 * Convite de activação (reutiliza a ligação de utilização única de "Gestão de Utilizadores", 72 h) enviado
 * para o e-mail APROVADO da conta. Sem SMTP ou com falha de envio, a aprovação mantém-se e o estado indica
 * a activação pendente; `manual` devolve a ligação para entrega presencial (como na Gestão de Utilizadores).
 */
export async function sendInvite(sess: Session, id: string, base: string, opts: { manual?: boolean } = {}) {
  requirePerm(sess, "access.requests");
  const r = await prisma.accessRequest.findUnique({ where: { id } });
  if (!r) throw new ActionError("Pedido inexistente.", 404);
  if (r.status !== "aprovado" || !r.userId) throw new ActionError("O convite só é enviado depois da aprovação.", 409);
  const user = await prisma.user.findUnique({ where: { id: r.userId } });
  if (!user) throw new ActionError("Conta inexistente.", 404);
  if (user.status === "activo" && user.passwordHash) {
    await prisma.accessRequest.update({ where: { id }, data: { inviteStatus: "activada" } });
    return { inviteStatus: "activada", email: user.email };
  }
  if (user.status === "inactivo" || user.status === "bloqueado") throw new ActionError("A conta está inactiva ou bloqueada.", 409);
  const t = await issueToken(user.id, user.passwordHash ? "reset" : "activation", sess.userId, 72);
  const url = `${base}${t.path}`;
  let inviteStatus = "nao_configurado";
  let error: string | null = null;
  if (mailEnabled()) {
    try {
      await sendMail(
        user.email,
        "Portal Residencial Laguna — acesso aprovado",
        `Olá ${user.name},\n\nO seu pedido de acesso à área de moradores do Residencial Laguna foi aprovado.\nPara activar a conta e definir a sua palavra-passe utilize a ligação (válida durante ${t.expiresHours} horas, utilização única):\n\n${url}\n\nSe não pediu este acesso, ignore este e-mail e contacte a gestão do condomínio.`,
      );
      inviteStatus = "enviado";
    } catch (e) {
      inviteStatus = "falhou";
      error = (e instanceof Error ? e.message : String(e)).slice(0, 480);
      console.warn(`[pedidos de acesso] convite não enviado (${id}): ${(e as { code?: string; responseCode?: number }).code ?? (e as { responseCode?: number }).responseCode ?? "erro"}`);
    }
  }
  await prisma.accessRequest.update({
    where: { id },
    data: { inviteStatus, inviteSentAt: inviteStatus === "enviado" ? new Date() : r.inviteSentAt, inviteError: error, history: pushHist(r.history, sess.name, `Convite de activação: ${inviteStatus === "enviado" ? `enviado para ${user.email}` : inviteStatus === "falhou" ? "falhou o envio" : "e-mail não configurado"}${opts.manual ? " · ligação gerada para entrega presencial" : ""}.`) },
  });
  await prisma.userAuditLog.create({ data: { actorId: sess.userId, actorName: sess.name, targetId: user.id, targetName: user.name, action: "activacao_iniciada", after: JSON.stringify({ emailed: inviteStatus === "enviado", expiresHours: t.expiresHours, request: id }) } });
  // a ligação só é devolvida para entrega presencial, quando não foi enviada por e-mail
  return { inviteStatus, email: user.email, error: error ?? undefined, expiresHours: t.expiresHours, link: opts.manual && inviteStatus !== "enviado" ? url : undefined };
}
