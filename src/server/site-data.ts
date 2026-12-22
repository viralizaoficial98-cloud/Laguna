/**
 * Leitura do conteúdo para as páginas públicas (componentes de servidor).
 * Normal: versão publicada (página estática, revalidada ao publicar).
 * Pré-visualização (Draft Mode): rascunho — só para uma sessão com permissão de edição.
 */
import { cookies, draftMode } from "next/headers";
import type { PageContent, SectionValue, SiteImageValue, SitePageKey } from "@/config/site-content";
import { getSession } from "./auth";
import { canEditSite, getDraftContent, getPublishedContent } from "./mgmt/site-content";

export async function isPreview() {
  if (!(await draftMode()).isEnabled) return false;
  const jar = await cookies();
  const req = new Request("http://localhost/", { headers: { cookie: jar.toString() } });
  const s = await getSession(req).catch(() => null);
  return canEditSite(s?.session);
}

export async function siteContent(key: SitePageKey): Promise<PageContent> {
  return (await isPreview()) ? getDraftContent(key) : getPublishedContent(key);
}

// ——— leitura tipada dos campos ———
export const txt = (s: SectionValue | undefined, k: string) => (typeof s?.[k] === "string" ? (s[k] as string) : "");
export const pic = (s: SectionValue | undefined, k: string) => (s?.[k] && typeof s[k] === "object" ? (s[k] as SiteImageValue) : null);
export const items = (s: SectionValue | undefined, k = "items") => (Array.isArray(s?.[k]) ? (s[k] as Record<string, unknown>[]) : []);
export const shown = (s: SectionValue | undefined) => !!s && s.visible !== false;
export const paragraphs = (v: string) => v.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
