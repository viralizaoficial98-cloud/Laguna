import { revalidatePath } from "next/cache";
import { assertSameOrigin, requireSession } from "@/server/auth";
import { assertPageKey, publishSitePage } from "@/server/mgmt/site-content";
import { pageDef } from "@/config/site-content";
import { handle, json } from "@/server/http";

/** Publica o rascunho e revalida as páginas públicas afectadas (sem nova compilação). */
export async function POST(req: Request, ctx: { params: Promise<{ key: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const key = assertPageKey((await ctx.params).key);
    const result = await publishSitePage(session, key);
    const def = pageDef(key)!;
    revalidatePath(def.path);
    for (const p of def.alsoRevalidate) {
      if (p.type) revalidatePath(p.path, p.type);
      else revalidatePath(p.path);
    }
    return json(result);
  });
}
