import { assertSameOrigin, requireSession } from "@/server/auth";
import { assertPageKey, getSitePageForEdit, restoreRevision, saveSiteDraft } from "@/server/mgmt/site-content";
import { handle, json, readJson } from "@/server/http";

/** Conteúdo editável (rascunho, ou a versão publicada se não houver rascunho) e histórico. */
export async function GET(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => json(await getSitePageForEdit((await requireSession(req)).session, assertPageKey((await ctx.params).key))));
}

/** Grava o rascunho ({ content, baseVersion }) ou repõe uma versão anterior como rascunho ({ restore }). */
export async function PUT(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const key = assertPageKey((await ctx.params).key);
    const body = await readJson<{ content?: unknown; baseVersion?: number; restore?: string }>(req, 2_500_000);
    if (typeof body.restore === "string") return json(await restoreRevision(session, key, body.restore));
    return json(await saveSiteDraft(session, key, body.content, typeof body.baseVersion === "number" ? body.baseVersion : undefined));
  });
}
