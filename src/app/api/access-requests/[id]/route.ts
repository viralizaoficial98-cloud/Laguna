import { assertSameOrigin, requireSession } from "@/server/auth";
import { getAccessRequest, updateAccessRequest } from "@/server/mgmt/access-requests";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => json(await getAccessRequest((await requireSession(req)).session, (await ctx.params).id)));
}

/** Corrigir os dados de um pedido pendente (inclui associar a fracção). */
export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await updateAccessRequest(session, (await ctx.params).id, await readJson(req, 5_000)));
  });
}
