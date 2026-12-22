/**
 * Conteúdo do site público: rascunho → pré-visualização → publicação, com histórico.
 * As páginas públicas só lêem a versão PUBLICADA; o rascunho só é visível em pré-visualização
 * (Draft Mode do Next.js) para quem tem permissão para editar o conteúdo.
 */
import type { Session } from "@/types";
import { can } from "@/config/permissions";
import { ContentError, SITE_PAGE_KEYS, defaultContent, normalizeContent, pageDef, uploadedImageIds, type PageContent, type SitePageKey } from "@/config/site-content";
import { prisma } from "../db";
import { ActionError } from "../errors";
import { auditLog, mid, requirePerm, withWrite } from "./common";

export function assertPageKey(key: string): SitePageKey {
  if (!(SITE_PAGE_KEYS as string[]).includes(key)) throw new ActionError("Página desconhecida.", 404);
  return key as SitePageKey;
}

function parse(json: string | null | undefined): unknown {
  if (!json) return null;
  try {
    return JSON.parse(json);
  } catch {
    return null;
  }
}

const isBuild = () => process.env.NEXT_PHASE === "phase-production-build";

/**
 * Conteúdo publicado de uma página (o que o público vê). Sem publicação: o conteúdo inicial do site.
 * Durante a compilação sem base de dados usa o conteúdo inicial; em funcionamento, um erro da base de dados
 * propaga-se para o Next manter a versão anterior em cache em vez de a substituir.
 */
export async function getPublishedContent(key: SitePageKey): Promise<PageContent> {
  try {
    const row = await prisma.sitePage.findUnique({ where: { key }, select: { published: true } });
    const raw = parse(row?.published);
    return raw ? normalizeContent(key, raw, false) : defaultContent(key);
  } catch (e) {
    if (isBuild()) return defaultContent(key);
    throw e;
  }
}

/** Rascunho (ou, sem rascunho, a versão publicada) — apenas para pré-visualização e edição. */
export async function getDraftContent(key: SitePageKey): Promise<PageContent> {
  const row = await prisma.sitePage.findUnique({ where: { key }, select: { draft: true, published: true } });
  const raw = parse(row?.draft) ?? parse(row?.published);
  return raw ? normalizeContent(key, raw, false) : defaultContent(key);
}

function requireEdit(sess: Session) {
  requirePerm(sess, "site.content.edit");
}

export async function listSitePages(sess: Session) {
  requireEdit(sess);
  const rows = await prisma.sitePage.findMany();
  return SITE_PAGE_KEYS.map((key) => {
    const def = pageDef(key)!;
    const r = rows.find((x) => x.key === key);
    return {
      key,
      label: def.label,
      path: def.path,
      hasDraft: !!r?.draft,
      draftAt: r?.draftAt?.toISOString() ?? null,
      draftBy: r?.draftBy ?? null,
      published: !!r?.published,
      publishedAt: r?.publishedAt?.toISOString() ?? null,
      publishedBy: r?.publishedBy ?? null,
      publishedVersion: r?.publishedVersion ?? 0,
    };
  });
}

export async function getSitePageForEdit(sess: Session, key: SitePageKey) {
  requireEdit(sess);
  const [row, history] = await Promise.all([
    prisma.sitePage.findUnique({ where: { key } }),
    prisma.sitePageRevision.findMany({ where: { pageKey: key }, orderBy: { at: "desc" }, take: 30, select: { id: true, action: true, version: true, by: true, at: true } }),
  ]);
  const published = parse(row?.published);
  const draft = parse(row?.draft);
  return {
    key,
    content: normalizeContent(key, draft ?? published ?? defaultContent(key), false),
    hasDraft: !!draft,
    draftVersion: row?.draftVersion ?? 0,
    draftAt: row?.draftAt?.toISOString() ?? null,
    draftBy: row?.draftBy ?? null,
    publishedVersion: row?.publishedVersion ?? 0,
    publishedAt: row?.publishedAt?.toISOString() ?? null,
    publishedBy: row?.publishedBy ?? null,
    canPublish: can(sess.role, "site.content.publish"),
    history: history.map((h) => ({ ...h, at: h.at.toISOString() })),
  };
}

/** Confirma que as imagens carregadas existem e foram carregadas para o site. */
async function assertImages(content: PageContent) {
  const ids = uploadedImageIds(content);
  if (!ids.length) return;
  const found = await prisma.storedFile.findMany({ where: { id: { in: ids }, category: "site" }, select: { id: true } });
  const missing = ids.filter((id) => !found.some((f) => f.id === id));
  if (missing.length) throw new ActionError("Uma das imagens já não está disponível. Carregue-a novamente.", 422);
}

/**
 * Grava o rascunho. `baseVersion` evita sobrepor, sem aviso, o rascunho que outra pessoa gravou entretanto.
 */
export async function saveSiteDraft(sess: Session, key: SitePageKey, input: unknown, baseVersion?: number) {
  requireEdit(sess);
  let content: PageContent;
  try {
    content = normalizeContent(key, input, true);
  } catch (e) {
    if (e instanceof ContentError) throw new ActionError(e.message, 422, { errors: e.errors });
    throw e;
  }
  await assertImages(content);
  const json = JSON.stringify(content);
  if (json.length > 2_000_000) throw new ActionError("Conteúdo demasiado extenso.", 413);
  return withWrite(
    async (tx) => {
      const cur = await tx.sitePage.findUnique({ where: { key } });
      if (baseVersion !== undefined && cur && cur.draftVersion !== baseVersion) {
        throw new ActionError(`O rascunho foi alterado por ${cur.draftBy ?? "outro utilizador"} entretanto. Recarregue a página antes de gravar.`, 409);
      }
      const version = (cur?.draftVersion ?? 0) + 1;
      const now = new Date();
      await tx.sitePage.upsert({
        where: { key },
        create: { key, draft: json, draftVersion: version, draftBy: sess.name, draftAt: now },
        update: { draft: json, draftVersion: version, draftBy: sess.name, draftAt: now },
      });
      await tx.sitePageRevision.create({ data: { id: mid("spr"), pageKey: key, action: "rascunho", version, content: json, by: sess.name, byUserId: sess.userId } });
      await auditLog(tx, sess, "Conteúdo do site — rascunho gravado", "site_page", key, `${pageDef(key)!.label} · rascunho ${version}`);
      return { draftVersion: version, draftAt: now.toISOString(), draftBy: sess.name };
    },
    { bump: false },
  );
}

/** Publica o rascunho: passa a ser o conteúdo que o público vê. */
export async function publishSitePage(sess: Session, key: SitePageKey) {
  requirePerm(sess, "site.content.publish");
  return withWrite(
    async (tx) => {
      const cur = await tx.sitePage.findUnique({ where: { key } });
      if (!cur?.draft) throw new ActionError("Não há alterações por publicar nesta página.", 409);
      // valida de novo no momento da publicação (regras actuais)
      let content: PageContent;
      try {
        content = normalizeContent(key, parse(cur.draft), true);
      } catch (e) {
        if (e instanceof ContentError) throw new ActionError(e.message, 422, { errors: e.errors });
        throw e;
      }
      await assertImages(content);
      const json = JSON.stringify(content);
      const version = cur.publishedVersion + 1;
      const now = new Date();
      await tx.sitePage.update({ where: { key }, data: { published: json, publishedVersion: version, publishedBy: sess.name, publishedAt: now, draft: null } });
      await tx.sitePageRevision.create({ data: { id: mid("spr"), pageKey: key, action: "publicado", version, content: json, by: sess.name, byUserId: sess.userId } });
      await auditLog(tx, sess, "Conteúdo do site publicado", "site_page", key, `${pageDef(key)!.label} · versão ${version}`);
      return { publishedVersion: version, publishedAt: now.toISOString(), publishedBy: sess.name };
    },
    { bump: false },
  );
}

/** Descarta o rascunho (volta à versão publicada). */
export async function discardSiteDraft(sess: Session, key: SitePageKey) {
  requireEdit(sess);
  return withWrite(
    async (tx) => {
      const cur = await tx.sitePage.findUnique({ where: { key } });
      if (!cur?.draft) return { ok: true };
      await tx.sitePage.update({ where: { key }, data: { draft: null, draftBy: sess.name, draftAt: new Date() } });
      await tx.sitePageRevision.create({ data: { id: mid("spr"), pageKey: key, action: "descartado", version: cur.draftVersion, content: cur.draft, by: sess.name, byUserId: sess.userId } });
      await auditLog(tx, sess, "Conteúdo do site — rascunho descartado", "site_page", key, pageDef(key)!.label);
      return { ok: true };
    },
    { bump: false },
  );
}

/** Conteúdo de uma revisão (para repor como rascunho). */
export async function restoreRevision(sess: Session, key: SitePageKey, revisionId: string) {
  requireEdit(sess);
  const rev = await prisma.sitePageRevision.findUnique({ where: { id: revisionId } });
  if (!rev || rev.pageKey !== key) throw new ActionError("Versão inexistente.", 404);
  return saveSiteDraft(sess, key, parse(rev.content));
}

/** Uma imagem do site é pública quando está na versão publicada de alguma página. */
export async function isPublishedImage(fileId: string) {
  const rows = await prisma.sitePage.findMany({ where: { published: { contains: fileId } }, select: { published: true } });
  return rows.some((r) => uploadedImageIds(parse(r.published)).includes(fileId));
}

export function canEditSite(sess: Session | null | undefined) {
  return !!sess && can(sess.role, "site.content.edit");
}
