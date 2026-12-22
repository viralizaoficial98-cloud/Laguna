/**
 * ASSINATURA GRÁFICA em recibos de pagamento e circulares — reutiliza o cadastro de assinaturas
 * (src/server/mgmt/signature.ts, página "Assinatura electrónica").
 *
 * - É uma IMAGEM de assinatura ("assinatura gráfica"), não uma assinatura digital com certificado.
 * - O titular autoriza expressamente cada uso (recibos / circulares) na sua assinatura activa.
 * - Quem emite o documento escolhe uma das assinaturas autorizadas (ou "sem assinatura gráfica").
 * - A versão emitida guarda um retrato (signatureId, nome, cargo, quem, quando): voltar a descarregar
 *   produz o mesmo documento, mesmo que a assinatura seja depois substituída ou revogada.
 * - A imagem só é servida a quem pode ver o documento em que está aplicada (ou a quem pode emitir esse
 *   tipo de documento, para pré-visualizar assinaturas autorizadas).
 */
import type { CircularRecipients, Session } from "@/types";
import { circularTargets } from "@/lib/circular";
import { can } from "@/config/permissions";
import { prisma } from "../db";
import { ActionError } from "../errors";
import { storageDir } from "../files";
import { auditLog, requirePerm, withWrite } from "./common";
import path from "node:path";
import { readFile } from "node:fs/promises";

export type SignatureUse = "receipts" | "circulars";

export interface SignatureSnapshot {
  signatureId: string | null;
  displayName?: string;
  title?: string;
  issuedBy?: string;
  issuedAt?: string;
  /** recibo emitido antes desta versão (sem assinatura gráfica) */
  legacy?: boolean;
}

const usePerm = { receipts: "receipts.issue", circulars: "circulars.issue" } as const;
const useField = { receipts: "useForReceipts", circulars: "useForCirculars" } as const;
const parse = (raw: string | null | undefined): SignatureSnapshot | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as SignatureSnapshot;
  } catch {
    return null;
  }
};

/** O titular autoriza (ou retira) o uso da sua assinatura activa em recibos e circulares. */
export async function setSignatureUses(sess: Session, uses: { receipts?: boolean; circulars?: boolean }) {
  requirePerm(sess, "signature.manage");
  return withWrite(async (tx) => {
    const cur = await tx.signature.findFirst({ where: { userId: sess.userId, active: true } });
    if (!cur) throw new ActionError("Carregue primeiro a imagem da assinatura.", 400);
    const data = { useForReceipts: uses.receipts ?? cur.useForReceipts, useForCirculars: uses.circulars ?? cur.useForCirculars };
    await tx.signature.update({ where: { id: cur.id }, data });
    await auditLog(tx, sess, "Utilização da assinatura gráfica alterada", "signature", cur.id, `recibos: ${data.useForReceipts ? "sim" : "não"} · circulares: ${data.useForCirculars ? "sim" : "não"}`);
    return data;
  }, { bump: false });
}

/** Assinaturas gráficas activas autorizadas pelos titulares para um uso. */
export async function availableSignatures(sess: Session, use: SignatureUse) {
  if (!usePerm[use]) throw new ActionError("Uso inválido.", 400);
  requirePerm(sess, usePerm[use]);
  const rows = await prisma.signature.findMany({ where: { active: true, [useField[use]]: true }, orderBy: { createdAt: "desc" } });
  const users = await prisma.user.findMany({ where: { id: { in: rows.map((r) => r.userId) } }, select: { id: true, name: true, status: true } });
  return rows
    .filter((r) => users.find((u) => u.id === r.userId)?.status === "activo")
    .map((r) => ({ id: r.id, displayName: r.displayName, title: r.title, own: r.userId === sess.userId }));
}

async function signaturePng(signatureId: string) {
  const sig = await prisma.signature.findUnique({ where: { id: signatureId } });
  if (!sig) throw new ActionError("Assinatura inexistente.", 404);
  const f = await prisma.storedFile.findUnique({ where: { id: sig.fileId } });
  if (!f) throw new ActionError("Imagem da assinatura indisponível.", 404);
  return readFile(path.join(/* turbopackIgnore: true */ storageDir(), f.storagePath));
}

/** Pré-visualização de uma assinatura autorizada para o uso indicado (ou da própria). */
export async function previewSignatureImage(sess: Session, signatureId: string, use: SignatureUse) {
  const sig = await prisma.signature.findUnique({ where: { id: signatureId } });
  if (!sig) throw new ActionError("Assinatura inexistente.", 404);
  const own = sig.userId === sess.userId && can(sess.role, "signature.manage");
  if (!own) {
    requirePerm(sess, usePerm[use]);
    if (!sig.active || !sig[useField[use]]) throw new ActionError("Esta assinatura não está autorizada para este documento.", 403);
  }
  return signaturePng(signatureId);
}

// ————————————————————————— Recibos —————————————————————————

async function receiptPayment(sess: Session, paymentId: string) {
  const staff = can(sess.role, "receipts.issue");
  // perfis sem acesso a recibos são recusados antes de consultar o pagamento (não revela se existe)
  if (!staff && sess.role !== "morador") throw new ActionError("Operação não autorizada para o seu perfil.", 403);
  const p = await prisma.payment.findUnique({ where: { id: paymentId } });
  if (!p) throw new ActionError("Pagamento inexistente.", 404);
  const owner = sess.role === "morador" && !!sess.residentId && (p.residentId === sess.residentId || (await prisma.resident.findUnique({ where: { id: sess.residentId } }))?.apartmentId === p.apartmentId);
  if (!staff && !owner) throw new ActionError("Operação não autorizada para o seu perfil.", 403);
  if (p.status !== "aprovado" || !p.receiptNumber) throw new ActionError("O recibo só existe para pagamentos validados.", 409);
  return { p, staff };
}

/** Estado do recibo: versão emitida (fixa) ou por emitir, e assinaturas disponíveis para quem emite. */
export async function receiptInfo(sess: Session, paymentId: string) {
  const { p, staff } = await receiptPayment(sess, paymentId);
  const issued = parse(p.receiptSignature);
  const signers = staff && !issued ? await availableSignatures(sess, "receipts").catch(() => []) : undefined;
  return { paymentId: p.id, receiptNumber: p.receiptNumber, issued, signers, canChoose: staff };
}

/**
 * Emite (fixa) a versão do recibo. Só a primeira emissão grava; as seguintes devolvem a versão emitida.
 * Quem emite (gestão) escolhe a assinatura autorizada ou "sem assinatura"; o morador recebe a assinatura
 * autorizada mais recente (ou nenhuma, se não existir).
 */
export async function issueReceipt(sess: Session, paymentId: string, choice: { signatureId?: string | null }) {
  const { staff } = await receiptPayment(sess, paymentId);
  return withWrite(async (tx) => {
    const p = await tx.payment.findUniqueOrThrow({ where: { id: paymentId } });
    const existing = parse(p.receiptSignature);
    if (existing) return { issued: existing, created: false };
    let sig = null as Awaited<ReturnType<typeof tx.signature.findFirst>>;
    if (staff && choice.signatureId) {
      sig = await tx.signature.findFirst({ where: { id: choice.signatureId, active: true, useForReceipts: true } });
      if (!sig) throw new ActionError("A assinatura escolhida não está autorizada para recibos.", 400);
    } else if (!staff || choice.signatureId === undefined) {
      sig = await tx.signature.findFirst({ where: { active: true, useForReceipts: true }, orderBy: { createdAt: "desc" } });
    }
    const snap: SignatureSnapshot = { signatureId: sig?.id ?? null, displayName: sig?.displayName, title: sig?.title, issuedBy: sess.name, issuedAt: new Date().toISOString() };
    await tx.payment.update({ where: { id: paymentId }, data: { receiptSignature: JSON.stringify(snap) } });
    await auditLog(tx, sess, "Recibo emitido", "payment", paymentId, `${p.receiptNumber} · ${sig ? `assinatura gráfica de ${sig.displayName}` : "sem assinatura gráfica"}`);
    return { issued: snap, created: true };
  }, { bump: false });
}

/** Imagem da assinatura da versão emitida do recibo (apenas a quem pode ver o recibo). */
export async function receiptSignatureImage(sess: Session, paymentId: string) {
  const { p } = await receiptPayment(sess, paymentId);
  const snap = parse(p.receiptSignature);
  if (!snap?.signatureId) throw new ActionError("Recibo sem assinatura gráfica.", 404);
  return signaturePng(snap.signatureId);
}

// ————————————————————————— Circulares —————————————————————————

async function circularFor(sess: Session, circularId: string) {
  const c = await prisma.circular.findUnique({ where: { id: circularId } });
  if (!c) throw new ActionError("Circular inexistente.", 404);
  const issuer = can(sess.role, "circulars.issue");
  // leitura: quem emite; a gestão nas circulares publicadas; o morador só nas publicadas que lhe são dirigidas
  let allowed = issuer || (c.status === "publicada" && can(sess.role, "circulars.view_all"));
  if (!allowed && c.status === "publicada" && sess.role === "morador" && sess.residentId) {
    const res = await prisma.resident.findUnique({ where: { id: sess.residentId } });
    const apt = res?.apartmentId ? await prisma.apartment.findUnique({ where: { id: res.apartmentId } }) : null;
    let recipients: CircularRecipients = { mode: "todos", blocks: {}, listInBody: false };
    try {
      recipients = JSON.parse(c.recipients) as CircularRecipients;
    } catch {
      /* destinatários inválidos → todos */
    }
    allowed = circularTargets({ recipients }, apt ?? undefined);
  }
  if (!allowed) throw new ActionError("Operação não autorizada para o seu perfil.", 403);
  return { c, issuer };
}

export async function circularSignatureInfo(sess: Session, circularId: string) {
  const { c, issuer } = await circularFor(sess, circularId);
  return { circularId: c.id, status: c.status, signature: parse(c.signature), canApply: issuer && c.status === "rascunho" };
}

/** Aplica (ou retira) a assinatura gráfica numa circular em RASCUNHO. Depois de publicada fica fixa. */
export async function applyCircularSignature(sess: Session, circularId: string, signatureId: string | null) {
  requirePerm(sess, "circulars.issue");
  return withWrite(async (tx) => {
    const c = await tx.circular.findUnique({ where: { id: circularId } });
    if (!c) throw new ActionError("Guarde primeiro a circular (rascunho) para aplicar a assinatura.", 404);
    if (c.status !== "rascunho") throw new ActionError("A circular já foi publicada: a versão publicada e a respectiva assinatura são preservadas.", 409);
    let snap: SignatureSnapshot | null = null;
    if (signatureId) {
      const sig = await tx.signature.findFirst({ where: { id: signatureId, active: true, useForCirculars: true } });
      if (!sig) throw new ActionError("A assinatura escolhida não está autorizada para circulares.", 400);
      snap = { signatureId: sig.id, displayName: sig.displayName, title: sig.title, issuedBy: sess.name, issuedAt: new Date().toISOString() };
    }
    await tx.circular.update({ where: { id: circularId }, data: { signature: snap ? JSON.stringify(snap) : null } });
    await auditLog(tx, sess, snap ? "Assinatura gráfica aplicada à circular" : "Assinatura gráfica retirada da circular", "circular", circularId, `${c.number}${snap ? ` · ${snap.displayName}` : ""}`);
    return { signature: snap };
  });
}

export async function circularSignatureImage(sess: Session, circularId: string) {
  const { c } = await circularFor(sess, circularId);
  const snap = parse(c.signature);
  if (!snap?.signatureId) throw new ActionError("Circular sem assinatura gráfica.", 404);
  return signaturePng(snap.signatureId);
}
