/**
 * Declarações do condomínio: pedido pelo morador (ou emissão directa pela gestão), análise, verificação dos
 * requisitos com dados do sistema, assinatura pelo responsável (com confirmação), PDF com QR e disponibilização.
 * Estados: solicitada → em_analise → aguardando_assinatura → emitida; rejeitada; cancelada; anulada (revogada).
 */
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { readFile } from "node:fs/promises";
import type { Session } from "@/types";
import { prisma, type Tx } from "../db";
import { ActionError } from "../errors";
import { saveFile, storageDir } from "../files";
import { appUrl } from "../auth";
import { loadState } from "../state";
import { computeAccount } from "@/lib/account";
import { siteConfig } from "@/config/site";
import { formatLongDatePT, currentYear } from "@/lib/utils";
import { auditLog, isoDate, mid, normalizeName, notify, requirePerm, withWrite } from "./common";
import { buildDeclarationPdf } from "./declaration-pdf";
import { imageSignatureProvider, loadActiveSignatureImage } from "./signature";

export type DeclStatus = "solicitada" | "em_analise" | "aguardando_assinatura" | "emitida" | "rejeitada" | "cancelada" | "anulada";

const ADDRESS = `${siteConfig.letterheadName}, ${siteConfig.location.street}, ${siteConfig.location.district}, ${siteConfig.location.city}, ${siteConfig.location.country}`;

export const DEFAULT_TYPES = [
  {
    code: "residencia",
    name: "Declaração de residência no condomínio",
    requirement: "residencia",
    template:
      "Para os devidos efeitos, a Administração do {{condominio}} declara que {{nome}} reside na fracção {{fraccao}} (Bloco {{bloco}}, tipologia {{tipologia}}) deste condomínio, sito em {{morada}}{{desde_texto}}.\n\nA presente declaração destina-se a {{finalidade}} e é emitida com base nos registos do condomínio.",
  },
  {
    code: "morada",
    name: "Declaração de morada",
    requirement: "residencia",
    template: "A Administração do {{condominio}} declara, para os devidos efeitos, que {{nome}} tem como morada a fracção {{fraccao}}, Bloco {{bloco}}, do {{condominio}}, {{morada}}.\n\nA presente declaração destina-se a {{finalidade}}.",
  },
  {
    code: "titularidade",
    name: "Declaração de titularidade da fracção",
    requirement: "titularidade",
    template:
      "A Administração do {{condominio}} declara que, de acordo com os registos do condomínio e com a documentação apresentada, {{nome}} figura como proprietário(a) da fracção {{fraccao}} (Bloco {{bloco}}, tipologia {{tipologia}}).\n\nA presente declaração não substitui o registo predial e destina-se a {{finalidade}}.",
  },
  {
    code: "situacao_financeira",
    name: "Declaração de situação financeira",
    requirement: "situacao_financeira",
    template:
      "A Administração do {{condominio}} declara que, à data de {{data}}, a fracção {{fraccao}} (Bloco {{bloco}}) apresenta a seguinte situação perante o condomínio no período de ocupação de {{nome}}: quotas emitidas {{quotas_emitidas}}; valores pagos {{valores_pagos}}; valores em dívida vencidos {{divida_vencida}}; pagamentos em validação {{em_validacao}}.\n\nA presente declaração destina-se a {{finalidade}}.",
  },
  {
    code: "quotas_regularizadas",
    name: "Declaração de quotas regularizadas",
    requirement: "sem_divida",
    template:
      "A Administração do {{condominio}} declara que, à data de {{data}}, a fracção {{fraccao}} (Bloco {{bloco}}), ocupada por {{nome}}, não apresenta quotas vencidas nem outros valores em dívida confirmados perante o condomínio.\n\nA presente declaração destina-se a {{finalidade}}.",
  },
  {
    code: "outra",
    name: "Outra declaração administrativa",
    requirement: "nenhum",
    template: "A Administração do {{condominio}} declara, relativamente a {{nome}}, fracção {{fraccao}} (Bloco {{bloco}}), o seguinte:\n\n[texto a redigir pela Administração]\n\nA presente declaração destina-se a {{finalidade}}.",
  },
];

export async function ensureTypes() {
  const n = await prisma.declarationType.count();
  if (n) return;
  await prisma.declarationType.createMany({ data: DEFAULT_TYPES.map((t, i) => ({ ...t, position: i, active: true, residentCanRequest: true })), skipDuplicates: true });
}

export async function listTypes(sess: Session) {
  await ensureTypes();
  const types = await prisma.declarationType.findMany({ orderBy: { position: "asc" } });
  return sess.role === "morador" ? types.filter((t) => t.active && t.residentCanRequest) : types;
}

export async function saveType(sess: Session, t: { code: string; name: string; template: string; requirement: string; active?: boolean; residentCanRequest?: boolean; description?: string }) {
  requirePerm(sess, "declarations.manage");
  if (!/^[a-z0-9_]{3,40}$/.test(t.code)) throw new ActionError("Código inválido (a-z, 0-9, _).", 400);
  if (!["nenhum", "residencia", "titularidade", "sem_divida", "situacao_financeira"].includes(t.requirement)) throw new ActionError("Requisito inválido.", 400);
  if (!t.name?.trim() || !t.template?.trim()) throw new ActionError("Indique o nome e o modelo do texto.", 400);
  return withWrite(async (tx) => {
    const r = await tx.declarationType.upsert({
      where: { code: t.code },
      create: { code: t.code, name: t.name.trim(), template: t.template, requirement: t.requirement, description: t.description ?? null, active: t.active ?? true, residentCanRequest: t.residentCanRequest ?? true, position: 100 },
      update: { name: t.name.trim(), template: t.template, requirement: t.requirement, description: t.description ?? null, active: t.active ?? true, residentCanRequest: t.residentCanRequest ?? true },
    });
    await auditLog(tx, sess, "Tipo de declaração guardado", "declaration_type", t.code, t.name);
    return r;
  }, { bump: false });
}

type Hist = { at: string; by: string; text: string; status?: DeclStatus };
const hist = (h: string | null | undefined): Hist[] => (h ? JSON.parse(h) : []);
const push = (h: string, e: Omit<Hist, "at">) => JSON.stringify([...hist(h), { ...e, at: new Date().toISOString() }]);

async function nextNumber(tx: Tx) {
  const year = currentYear();
  const n = await tx.declaration.count({ where: { number: { startsWith: `DEC-${year}-` } } });
  return `DEC-${year}-${String(n + 1).padStart(4, "0")}`;
}

/** Dados verificados no sistema + verificação dos requisitos do tipo de declaração. */
async function verify(tx: Tx, decl: { apartmentId: string; residentId: string | null; partyId?: string | null; subjectName: string }, requirement: string, ownershipConfirmed: boolean) {
  const state = await loadState(tx);
  const apt = state.apartments.find((a) => a.id === decl.apartmentId);
  if (!apt) throw new ActionError("Fracção inexistente.", 404);
  const residents = state.residents.filter((r) => r.apartmentId === apt.id && r.status === "activo");
  // titular identificado por referência (morador da fracção); registos antigos: pelo nome
  const subjectResident = (decl.residentId ? residents.find((r) => r.id === decl.residentId) : null) ?? residents.find((r) => normalizeName(r.name) === normalizeName(decl.subjectName)) ?? null;
  const resident = subjectResident ?? residents.find((r) => r.id === apt.residentId) ?? null;
  const slots = await tx.activeHolderSlot.findMany({ where: { apartmentId: apt.id } });
  const holders = await tx.fractionHolder.findMany({ where: { id: { in: slots.map((s) => s.holderId) } }, include: { party: true } });
  const owner = holders.find((h) => h.role === "proprietario")?.party ?? null;
  const tenant = holders.find((h) => h.role === "inquilino")?.party ?? null;
  const occupancy = state.occupancies.find((o) => o.apartmentId === apt.id && o.residentId === resident?.id && !o.to);
  const acc = computeAccount({ apartmentId: apt.id, quotas: state.quotas, payments: state.payments, charges: state.charges, reservations: state.reservations, occupancy });
  const subj = normalizeName(decl.subjectName);
  const isParty = (p: { id: string; name: string } | null) => !!p && (decl.partyId ? p.id === decl.partyId : normalizeName(p.name) === subj);
  const checks: { label: string; ok: boolean; detail: string }[] = [];
  if (requirement === "residencia") {
    checks.push({ label: "Residente ou inquilino registado na fracção", ok: !!subjectResident || isParty(tenant), detail: residents.length || tenant ? `Moradores: ${residents.map((r) => r.name).join(", ") || "—"} · Inquilino: ${tenant?.name ?? "—"}` : "Sem morador nem inquilino registado." });
  }
  if (requirement === "titularidade") {
    checks.push({ label: "Proprietário registado na fracção", ok: isParty(owner), detail: owner ? `Proprietário registado: ${owner.name}` : "Sem proprietário registado." });
    checks.push({ label: "Titularidade comprovada por documento (confirmação da gestão)", ok: ownershipConfirmed, detail: ownershipConfirmed ? "Confirmado." : "Confirme que a documentação de titularidade foi apresentada e verificada." });
  }
  if (requirement === "sem_divida") {
    checks.push({ label: "Sem dívidas confirmadas", ok: acc.confirmedDebt === 0, detail: `Dívida confirmada: ${acc.confirmedDebt.toLocaleString("pt-PT")} Kz` });
    checks.push({ label: "Sem pagamentos por validar", ok: acc.inValidation === 0, detail: `Em validação: ${acc.inValidation.toLocaleString("pt-PT")} Kz` });
  }
  const kz = (v: number) => `${v.toLocaleString("pt-PT", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} Kz`;
  const vars: Record<string, string> = {
    condominio: siteConfig.letterheadName,
    nome: decl.subjectName,
    fraccao: `${apt.block}-${apt.number}`,
    bloco: apt.block,
    numero: apt.number,
    tipologia: apt.typology === "Duplex" ? "Duplex (3 quartos, sala e varanda)" : "T2",
    morada: `${siteConfig.location.street}, ${siteConfig.location.district}, ${siteConfig.location.city}`,
    data: formatLongDatePT(new Date().toISOString().slice(0, 10)),
    desde_texto: subjectResident?.since ? `, desde ${formatLongDatePT(subjectResident.since)}` : "",
    proprietario: owner?.name ?? "—",
    quotas_emitidas: kz(acc.quotasTotal),
    valores_pagos: kz(acc.paidTotal),
    divida_vencida: kz(acc.confirmedDebt),
    em_validacao: kz(acc.inValidation),
  };
  return { apt, resident, owner, tenant, account: acc, checks, ok: checks.every((c) => c.ok), vars };
}

export interface HolderCandidate {
  /** "res:<id>" (morador) ou "pty:<id>" (proprietário/inquilino sem registo de morador) */
  ref: string;
  name: string;
  kind: "morador" | "proprietario" | "inquilino";
  label: string;
  residentId: string | null;
  partyId: string | null;
  /** papel de titular activo na fracção, se tiver */
  holderRole: "proprietario" | "inquilino" | null;
}

/**
 * Titulares elegíveis de uma fracção para um tipo de declaração: moradores activos associados à unidade e
 * titulares activos (proprietário/inquilino). Titularidade → só o proprietário; residência → moradores e inquilino.
 */
async function eligibleHolders(tx: Tx, apartmentId: string, requirement: string): Promise<HolderCandidate[]> {
  const [residents, slots] = await Promise.all([tx.resident.findMany({ where: { apartmentId, status: "activo" }, orderBy: { name: "asc" } }), tx.activeHolderSlot.findMany({ where: { apartmentId } })]);
  const holders = await tx.fractionHolder.findMany({ where: { id: { in: slots.map((x) => x.holderId) } }, include: { party: true } });
  const out: HolderCandidate[] = [];
  const roleOf = (residentId: string) => holders.find((h) => h.party.residentId === residentId);
  if (requirement !== "titularidade") {
    for (const r of residents) {
      const h = roleOf(r.id);
      const tag = h ? (h.role === "proprietario" ? "proprietário e morador" : "inquilino e morador") : r.type === "inquilino" ? "inquilino" : r.type === "proprietario" ? "proprietário e morador" : "morador";
      out.push({ ref: `res:${r.id}`, name: r.name, kind: "morador", label: `${r.name} — ${tag}`, residentId: r.id, partyId: h?.partyId ?? null, holderRole: (h?.role as "proprietario" | "inquilino" | undefined) ?? null });
    }
  }
  for (const h of holders) {
    if (requirement === "titularidade" && h.role !== "proprietario") continue;
    if (requirement === "residencia" && h.role !== "inquilino") continue;
    const dup = out.find((c) => (h.party.residentId && c.residentId === h.party.residentId) || normalizeName(c.name) === normalizeName(h.party.name));
    if (dup) continue;
    const kind = h.role as "proprietario" | "inquilino";
    out.push({ ref: `pty:${h.partyId}`, name: h.party.name, kind, label: `${h.party.name} — ${kind === "proprietario" ? "proprietário" : "inquilino"}`, residentId: h.party.residentId, partyId: h.partyId, holderRole: kind });
  }
  return out;
}

async function requirementOf(typeCode: string) {
  const t = await prisma.declarationType.findUnique({ where: { code: typeCode } });
  return t?.requirement ?? "nenhum";
}

/** Lista para o campo «Titular da declaração» (emissão pela gestão). */
export async function listEligibleHolders(sess: Session, apartmentId: string, typeCode?: string) {
  requirePerm(sess, "declarations.manage");
  await ensureTypes();
  const apt = await prisma.apartment.findUnique({ where: { id: apartmentId } });
  if (!apt) throw new ActionError("Fracção inexistente.", 404);
  const candidates = await prisma.$transaction((tx) => (typeCode ? requirementOf(typeCode) : Promise.resolve("nenhum")).then((req) => eligibleHolders(tx, apartmentId, req)));
  return { apartment: { id: apt.id, label: `${apt.block}-${apt.number}` }, candidates };
}

/** Confirma no servidor que o titular escolhido pertence à fracção (e é elegível para o tipo). */
async function resolveHolder(tx: Tx, apartmentId: string, requirement: string, ref: string) {
  const list = await eligibleHolders(tx, apartmentId, requirement);
  const c = list.find((x) => x.ref === ref);
  if (!c) throw new ActionError("O titular seleccionado não está associado a esta fracção (ou não é elegível para este tipo de declaração).", 422);
  return c;
}

const fill = (template: string, vars: Record<string, string>, purpose: string | null) => template.replace(/\{\{(\w+)\}\}/g, (_, k) => (k === "finalidade" ? purpose?.trim() || "os fins tidos por convenientes" : vars[k] ?? ""));

function publicDecl(d: Awaited<ReturnType<typeof prisma.declaration.findFirstOrThrow>>, typeName: string | undefined, staff: boolean) {
  return {
    id: d.id,
    number: d.number,
    typeCode: d.typeCode,
    typeName: typeName ?? d.typeCode,
    apartmentId: d.apartmentId,
    residentId: d.residentId,
    partyId: d.partyId,
    requesterResidentId: d.requesterResidentId,
    holderRef: d.residentId ? `res:${d.residentId}` : d.partyId ? `pty:${d.partyId}` : null,
    subjectName: d.subjectName,
    purpose: d.purpose,
    status: d.status as DeclStatus,
    channel: d.channel,
    requestedByName: d.requestedByName,
    requestedAt: d.requestedAt.toISOString(),
    content: staff || d.status === "emitida" ? d.content : null,
    checks: staff && d.checks ? JSON.parse(d.checks) : null,
    reviewedBy: d.reviewedBy,
    rejectionReason: d.rejectionReason,
    signerName: d.signerName,
    signerTitle: d.signerTitle,
    signedAt: d.signedAt?.toISOString() ?? null,
    signatureMode: (d.signatureMode ?? (d.signedAt ? "com_assinatura" : null)) as "com_assinatura" | "sem_assinatura" | null,
    issuedAt: (d.issuedAt ?? d.signedAt)?.toISOString() ?? null,
    issuedByName: d.issuedByName ?? d.signerName,
    pdfFileId: d.status === "emitida" || staff ? d.pdfFileId : null,
    verificationCode: d.status === "emitida" || staff ? d.verificationCode : null,
    revokedAt: d.revokedAt?.toISOString() ?? null,
    revokeReason: d.revokeReason,
    history: hist(d.history),
  };
}

export async function listDeclarations(sess: Session) {
  await ensureTypes();
  const staff = sess.role === "administrador" || sess.role === "gestor";
  if (!staff && sess.role !== "morador") throw new ActionError("Sem acesso às declarações.", 403);
  if (sess.role === "morador" && !sess.residentId) return { declarations: [], types: [] };
  const [rows, types] = await Promise.all([
    prisma.declaration.findMany({ where: staff ? {} : { OR: [{ residentId: sess.residentId }, { requesterResidentId: sess.residentId }] }, orderBy: { requestedAt: "desc" }, take: 500 }),
    listTypes(sess),
  ]);
  const name = new Map(types.map((t) => [t.code, t.name]));
  return { declarations: rows.map((d) => publicDecl(d, name.get(d.typeCode), staff)), types };
}

/** Pedido do morador (perfil) — Nelson e a Administração são notificados. */
export async function requestDeclaration(sess: Session, input: { typeCode: string; purpose?: string }) {
  requirePerm(sess, "declarations.request");
  await ensureTypes();
  const type = await prisma.declarationType.findUnique({ where: { code: input.typeCode } });
  if (!type || !type.active || !type.residentCanRequest) throw new ActionError("Tipo de declaração indisponível.", 400);
  return withWrite(async (tx) => {
    const resident = sess.residentId ? await tx.resident.findUnique({ where: { id: sess.residentId } }) : null;
    if (!resident?.apartmentId) throw new ActionError("A sua conta não está associada a uma fracção.", 400);
    const dup = await tx.declaration.findFirst({ where: { requesterResidentId: resident.id, typeCode: type.code, status: { in: ["solicitada", "em_analise", "aguardando_assinatura"] } } });
    if (dup) throw new ActionError(`Já existe um pedido em curso deste tipo (${dup.number}).`, 409);
    const number = await nextNumber(tx);
    const d = await tx.declaration.create({
      data: {
        id: mid("dec"),
        number,
        typeCode: type.code,
        apartmentId: resident.apartmentId,
        residentId: resident.id,
        requesterResidentId: resident.id,
        subjectName: resident.name,
        purpose: input.purpose?.trim().slice(0, 500) || null,
        status: "solicitada",
        channel: "portal",
        requestedByUserId: sess.userId,
        requestedByName: sess.name,
        requestedAt: new Date(),
        history: JSON.stringify([{ at: new Date().toISOString(), by: sess.name, text: "Declaração solicitada pelo morador.", status: "solicitada" }]),
      },
    });
    await notify(tx, { title: `Pedido de declaração ${number}`, body: `${type.name} — ${resident.name}`, roles: ["gestor", "administrador"], href: "/painel/declaracoes" });
    await auditLog(tx, sess, "Declaração solicitada", "declaration", d.id, `${number} · ${type.name}`);
    return publicDecl(d, type.name, false);
  });
}

/**
 * Emissão directa pela gestão (pedido presencial). O titular é escolhido entre os moradores/titulares
 * elegíveis da fracção (`holder`: "res:<id>" | "pty:<id>"); `subject` mantém-se por compatibilidade.
 */
export async function createDeclaration(sess: Session, input: { typeCode: string; apartmentId: string; holder?: string; subject?: "morador" | "proprietario" | "inquilino"; purpose?: string }) {
  requirePerm(sess, "declarations.manage");
  await ensureTypes();
  const type = await prisma.declarationType.findUnique({ where: { code: input.typeCode } });
  if (!type || !type.active) throw new ActionError("Tipo de declaração indisponível.", 400);
  return withWrite(async (tx) => {
    const apt = await tx.apartment.findUnique({ where: { id: input.apartmentId } });
    if (!apt) throw new ActionError("Seleccione a fracção.", 400);
    let ref = input.holder;
    if (!ref) {
      // compatibilidade: papel em vez de pessoa
      const list = await eligibleHolders(tx, apt.id, "nenhum");
      const want = input.subject ?? "morador";
      const c = want === "morador" ? (list.find((x) => x.residentId === apt.residentId) ?? list.find((x) => x.kind === "morador")) : list.find((x) => x.holderRole === want);
      if (!c) throw new ActionError(want === "morador" ? "A fracção não tem morador registado." : `A fracção não tem ${want === "proprietario" ? "proprietário" : "inquilino"} registado.`, 400);
      ref = c.ref;
    }
    const holder = await resolveHolder(tx, apt.id, type.requirement, ref);
    const subjectName = holder.name;
    const residentId = holder.residentId;
    const partyId = holder.partyId;
    const number = await nextNumber(tx);
    const d = await tx.declaration.create({
      data: {
        id: mid("dec"),
        number,
        typeCode: type.code,
        apartmentId: apt.id,
        residentId,
        partyId,
        subjectName,
        purpose: input.purpose?.trim().slice(0, 500) || null,
        status: "em_analise",
        channel: "presencial",
        requestedByUserId: sess.userId,
        requestedByName: sess.name,
        requestedAt: new Date(),
        reviewedBy: sess.name,
        history: JSON.stringify([{ at: new Date().toISOString(), by: sess.name, text: "Pedido presencial registado pela gestão.", status: "em_analise" }]),
      },
    });
    await auditLog(tx, sess, "Declaração criada (presencial)", "declaration", d.id, `${number} · ${type.name} · ${subjectName}`);
    return publicDecl(d, type.name, true);
  });
}

/** Gera o PDF da declaração (emissão ou pré-visualização). O nome do titular é o guardado no registo. */
async function renderPdf(
  d: { number: string; subjectName: string; purpose: string | null; content: string | null },
  typeName: string,
  apt: { block: string; number: string },
  o: { mode: "com_assinatura" | "sem_assinatura"; issuedAt: Date; code: string; verifyUrl: string; signer: { name: string; png: Buffer | null } | null; preview?: boolean; body?: string },
) {
  const fields: [string, string][] = [
    ["Documento N.º", d.number],
    ["Nome", d.subjectName],
    ["Fracção", `${apt.block}-${apt.number}`],
    ["Morada do condomínio", ADDRESS],
    ["Finalidade", d.purpose || "Não indicada"],
    ["Data de emissão", formatLongDatePT(o.issuedAt.toISOString().slice(0, 10))],
  ];
  if (o.mode === "com_assinatura" && o.signer) fields.push(["Responsável", `${o.signer.name} — Administração`]);
  return buildDeclarationPdf({ number: d.number, typeName, fields, body: o.body ?? d.content ?? "", issuedAt: o.issuedAt, mode: o.mode, signer: o.signer, verifyUrl: o.verifyUrl, verificationCode: o.code, preview: o.preview });
}

export type DeclOp =
  | { op: "review" }
  | { op: "prepare"; content?: string; ownershipConfirmed?: boolean; holder?: string }
  | { op: "sign"; confirm: boolean }
  | { op: "issue_unsigned"; confirm: boolean }
  | { op: "reject"; reason: string }
  | { op: "cancel"; reason?: string }
  | { op: "revoke"; reason: string };

export async function declarationOp(sess: Session, id: string, o: DeclOp, req?: Request) {
  return withWrite(async (tx) => {
    const d = await tx.declaration.findUnique({ where: { id } });
    if (!d) throw new ActionError("Declaração inexistente.", 404);
    const type = await tx.declarationType.findUnique({ where: { code: d.typeCode } });
    if (!type) throw new ActionError("Tipo de declaração inexistente.", 400);
    const own = sess.role === "morador" && !!sess.residentId && (d.requesterResidentId === sess.residentId || (!d.requesterResidentId && d.residentId === sess.residentId));
    const staff = sess.role === "administrador" || sess.role === "gestor";
    const status = d.status as DeclStatus;
    const save = async (data: Parameters<typeof tx.declaration.update>[0]["data"], text: string, next: DeclStatus) => {
      const u = await tx.declaration.update({ where: { id }, data: { ...data, status: next, history: push(d.history, { by: sess.name, text, status: next }) } });
      await auditLog(tx, sess, `Declaração: ${text}`, "declaration", id, d.number);
      return publicDecl(u, type.name, staff);
    };

    switch (o.op) {
      case "review": {
        requirePerm(sess, "declarations.manage");
        if (status !== "solicitada") throw new ActionError("Só pedidos 'Solicitada' podem passar a análise.", 400);
        return save({ reviewedBy: sess.name }, "Pedido em análise.", "em_analise");
      }
      case "prepare": {
        requirePerm(sess, "declarations.manage");
        if (!["em_analise", "aguardando_assinatura"].includes(status)) throw new ActionError("A declaração não está em análise.", 400);
        // titular escolhido pela gestão (validado no servidor); o requerente original mantém-se
        let holderData: { residentId: string | null; partyId: string | null; subjectName: string } | null = null;
        let holderNote = "";
        if (o.holder) {
          const h = await resolveHolder(tx, d.apartmentId, type.requirement, o.holder);
          holderData = { residentId: h.residentId, partyId: h.partyId, subjectName: h.name };
          if (normalizeName(h.name) !== normalizeName(d.subjectName) || h.residentId !== d.residentId) holderNote = ` Titular: ${d.subjectName} → ${h.name}.`;
        }
        const cur = holderData ? { ...d, ...holderData } : d;
        const v = await verify(tx, cur, type.requirement, !!o.ownershipConfirmed);
        await tx.declaration.update({ where: { id }, data: { checks: JSON.stringify({ at: new Date().toISOString(), ownershipConfirmed: !!o.ownershipConfirmed, items: v.checks }) } });
        if (!v.ok) throw new ActionError(`Requisitos não cumpridos: ${v.checks.filter((c) => !c.ok).map((c) => `${c.label} (${c.detail})`).join("; ")}`, 422);
        // com mudança de titular o texto sugerido é refeito (o texto anterior referia outra pessoa)
        const content = ((holderNote ? "" : o.content?.trim()) || fill(type.template, v.vars, d.purpose)).slice(0, 20000);
        if (content.includes("[texto a redigir")) throw new ActionError("Redija o texto da declaração antes de a enviar para emissão.", 400);
        return save({ ...(holderData ?? {}), content, checks: JSON.stringify({ at: new Date().toISOString(), ownershipConfirmed: !!o.ownershipConfirmed, items: v.checks }) }, `Declaração preparada e revista — a aguardar emissão.${holderNote}`, "aguardando_assinatura");
      }
      case "sign":
      case "issue_unsigned": {
        const signed = o.op === "sign";
        requirePerm(sess, signed ? "declarations.sign" : "declarations.manage");
        if (status !== "aguardando_assinatura") throw new ActionError("A declaração não está pronta para emissão.", 400);
        // a emissão (e a imagem de assinatura) só acontece com a confirmação expressa de quem emite
        if (o.confirm !== true) throw new ActionError(signed ? "Confirme a assinatura do documento." : "Confirme a emissão do documento.", 400);
        const sig = signed ? await loadActiveSignatureImage(sess.userId) : null;
        if (signed && !sig) throw new ActionError("Carregue a sua assinatura em Administração → Assinatura electrónica.", 400);
        const prev = d.checks ? JSON.parse(d.checks) : {};
        const v = await verify(tx, d, type.requirement, !!prev.ownershipConfirmed);
        if (!v.ok) throw new ActionError(`Os requisitos deixaram de estar cumpridos: ${v.checks.filter((c) => !c.ok).map((c) => c.label).join("; ")}`, 422);
        const code = randomBytes(8).toString("hex").toUpperCase();
        const issuedAt = new Date();
        const mode = signed ? ("com_assinatura" as const) : ("sem_assinatura" as const);
        let pdf = await renderPdf(d, type.name, v.apt, { mode, issuedAt, code, verifyUrl: `${appUrl(req)}/verificar?codigo=${code}`, signer: sig ? { name: sig.signature.displayName, png: sig.png } : null });
        if (signed) pdf = await imageSignatureProvider.seal(pdf, { documentId: d.id, signerUserId: sess.userId });
        const saved = await saveFile(pdf, `${d.number}.pdf`, sess, d.residentId, { tx, category: "declaration", apartmentId: d.apartmentId });
        const common = { signatureMode: mode, issuedAt, issuedByUserId: sess.userId, issuedByName: sess.name, pdfFileId: saved.id, pdfSha256: createHash("sha256").update(pdf).digest("hex"), verificationCode: code };
        const out = signed
          ? await save({ ...common, signedByUserId: sess.userId, signerName: sig!.signature.displayName, signerTitle: sig!.signature.title, signedAt: issuedAt, signatureId: sig!.signature.id, signatureProvider: imageSignatureProvider.id }, `Assinada por ${sig!.signature.displayName} e emitida (PDF ${saved.id}).`, "emitida")
          : await save(common, `Emitida sem assinatura por ${sess.name} — para assinar à mão depois de impressa (PDF ${saved.id}).`, "emitida");
        for (const rid of new Set([d.residentId, d.requesterResidentId].filter((x): x is string => !!x))) {
          await notify(tx, { title: `Declaração ${d.number} emitida`, body: `${type.name} — disponível para descarregar.`, roles: ["morador"], href: "/painel/declaracoes", residentId: rid });
        }
        return out;
      }
      case "reject": {
        requirePerm(sess, "declarations.manage");
        if (!["solicitada", "em_analise", "aguardando_assinatura"].includes(status)) throw new ActionError("Esta declaração já não pode ser rejeitada.", 400);
        if (!o.reason?.trim()) throw new ActionError("Indique o motivo da rejeição.", 400);
        const r = await save({ rejectionReason: o.reason.trim() }, `Rejeitada: ${o.reason.trim()}`, "rejeitada");
        const rid = d.requesterResidentId ?? d.residentId;
        if (rid) await notify(tx, { title: `Declaração ${d.number} rejeitada`, body: o.reason.trim(), roles: ["morador"], href: "/painel/declaracoes", residentId: rid });
        return r;
      }
      case "cancel": {
        if (!own && !staff) throw new ActionError("Sem permissão.", 403);
        if (own && !["solicitada", "em_analise"].includes(status)) throw new ActionError("O pedido já não pode ser cancelado.", 400);
        if (["emitida", "rejeitada", "cancelada", "anulada"].includes(status)) throw new ActionError("O pedido já está concluído.", 400);
        return save({}, `Cancelada${o.reason ? `: ${o.reason}` : ""}.`, "cancelada");
      }
      case "revoke": {
        requirePerm(sess, "declarations.sign");
        if (status !== "emitida") throw new ActionError("Só documentos emitidos podem ser anulados.", 400);
        if (!o.reason?.trim()) throw new ActionError("Indique o motivo da anulação.", 400);
        const r = await save({ revokedAt: new Date(), revokedBy: sess.name, revokeReason: o.reason.trim() }, `Documento anulado: ${o.reason.trim()}`, "anulada");
        for (const rid of new Set([d.residentId, d.requesterResidentId].filter((x): x is string => !!x))) {
          await notify(tx, { title: `Declaração ${d.number} anulada`, body: o.reason.trim(), roles: ["morador"], href: "/painel/declaracoes", residentId: rid });
        }
        return r;
      }
    }
  });
}

/** Pré-visualização dos dados verificados (sem alterar o estado); `holder` simula outro titular elegível. */
export async function previewDeclaration(sess: Session, id: string, ownershipConfirmed = false, holder?: string) {
  requirePerm(sess, "declarations.manage");
  const d = await prisma.declaration.findUnique({ where: { id } });
  if (!d) throw new ActionError("Declaração inexistente.", 404);
  const type = await prisma.declarationType.findUnique({ where: { code: d.typeCode } });
  if (!type) throw new ActionError("Tipo inexistente.", 404);
  return prisma.$transaction(async (tx) => {
    const candidates = await eligibleHolders(tx, d.apartmentId, type.requirement);
    const h = holder ? candidates.find((c) => c.ref === holder) : null;
    if (holder && !h) throw new ActionError("O titular seleccionado não está associado a esta fracção.", 422);
    const changed = !!h && (h.residentId !== d.residentId || normalizeName(h.name) !== normalizeName(d.subjectName));
    const cur = h ? { ...d, residentId: h.residentId, partyId: h.partyId, subjectName: h.name } : d;
    const v = await verify(tx, cur, type.requirement, ownershipConfirmed);
    return {
      checks: v.checks,
      ok: v.ok,
      suggested: !changed && d.content ? d.content : fill(type.template, v.vars, d.purpose),
      candidates,
      holderRef: d.residentId ? `res:${d.residentId}` : d.partyId ? `pty:${d.partyId}` : null,
      account: { confirmedDebt: v.account.confirmedDebt, inValidation: v.account.inValidation, paidTotal: v.account.paidTotal },
    };
  });
}

/** PDF de pré-visualização (marca de água, sem QR válido) no modo escolhido — não grava nada. */
export async function previewDeclarationPdf(sess: Session, id: string, mode: "com_assinatura" | "sem_assinatura", req?: Request) {
  requirePerm(sess, "declarations.manage");
  const d = await prisma.declaration.findUnique({ where: { id } });
  if (!d) throw new ActionError("Declaração inexistente.", 404);
  if (!["em_analise", "aguardando_assinatura"].includes(d.status)) throw new ActionError("A pré-visualização só está disponível antes da emissão.", 400);
  const type = await prisma.declarationType.findUnique({ where: { code: d.typeCode } });
  const apt = await prisma.apartment.findUnique({ where: { id: d.apartmentId } });
  if (!type || !apt) throw new ActionError("Dados da declaração incompletos.", 400);
  const body = d.content ?? (await prisma.$transaction(async (tx) => fill(type.template, (await verify(tx, d, type.requirement, false)).vars, d.purpose)));
  const sig = mode === "com_assinatura" ? await prisma.signature.findFirst({ where: { userId: sess.userId, active: true } }) : null;
  const pdf = await renderPdf(d, type.name, apt, { mode, issuedAt: new Date(), code: "", verifyUrl: `${appUrl(req)}/verificar`, signer: mode === "com_assinatura" ? { name: sig?.displayName ?? sess.name, png: null } : null, preview: true, body });
  return { pdf, name: `${d.number}-pre-visualizacao.pdf` };
}

/**
 * Descarregamento do PDF emitido. Gestão: sempre. Morador: apenas o requerente do pedido ou o titular, e só
 * depois de emitido (com ou sem assinatura). Qualquer outra conta é recusada.
 */
export async function declarationPdf(sess: Session, id: string) {
  const d = await prisma.declaration.findUnique({ where: { id } });
  if (!d || !d.pdfFileId) throw new ActionError("Declaração inexistente ou ainda não emitida.", 404);
  const staff = sess.role === "administrador" || sess.role === "gestor" || sess.role === "financeiro";
  const mine = sess.role === "morador" && !!sess.residentId && (d.requesterResidentId === sess.residentId || d.residentId === sess.residentId);
  if (!staff && !(mine && d.status === "emitida")) throw new ActionError("Sem permissão para descarregar este documento.", 403);
  const f = await prisma.storedFile.findUnique({ where: { id: d.pdfFileId } });
  if (!f) throw new ActionError("Ficheiro inexistente.", 404);
  const data = await readFile(path.join(/* turbopackIgnore: true */ storageDir(), f.storagePath)).catch(() => {
    throw new ActionError("O ficheiro não está disponível no armazenamento.", 410);
  });
  return { data, name: `${d.number}.pdf` };
}

/**
 * Verificação pública (QR): obtém os dados pelo código de verificação (o QR só contém o código).
 * Mostra o nome completo do titular guardado na emissão e o estado da assinatura.
 */
export async function verifyByCode(code: string) {
  if (!/^[A-F0-9]{16}$/.test(code)) return null;
  const d = await prisma.declaration.findUnique({ where: { verificationCode: code } });
  if (!d) return null;
  const type = await prisma.declarationType.findUnique({ where: { code: d.typeCode } });
  const apt = await prisma.apartment.findUnique({ where: { id: d.apartmentId } });
  const mode = d.signatureMode ?? (d.signerName ? "com_assinatura" : "sem_assinatura");
  const signed = mode === "com_assinatura";
  return {
    number: d.number,
    type: type?.name ?? d.typeCode,
    status: d.status,
    issuedAt: isoDate(d.issuedAt ?? d.signedAt),
    signedAt: isoDate(d.issuedAt ?? d.signedAt),
    fraction: apt ? `${apt.block}-${apt.number}` : null,
    holder: d.subjectName,
    signatureMode: mode,
    signed,
    signer: signed ? d.signerName : null,
    issuer: signed ? d.signerName : (d.issuedByName ?? null),
    revokedAt: isoDate(d.revokedAt),
    sha256: d.pdfSha256,
  };
}
