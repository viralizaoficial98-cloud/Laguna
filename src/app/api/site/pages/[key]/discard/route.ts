import { assertSameOrigin, requireSession } from "@/server/auth";
import { assertPageKey, discardSiteDraft } from "@/server/mgmt/site-content";
import { handle, json } from "@/server/http";

/** Descarta o rascunho da página (o site público não muda). */
export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await discardSiteDraft(session, assertPageKey((await ctx.params).key)));
  });
}
