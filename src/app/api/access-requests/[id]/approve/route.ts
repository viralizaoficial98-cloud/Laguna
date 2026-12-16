import { appUrl, assertSameOrigin, requireSession } from "@/server/auth";
import { approveAccessRequest } from "@/server/mgmt/access-requests";
import { handle, json, readJson } from "@/server/http";

/** Aprovar: cria/associa cadastro, vínculo e conta de Morador e envia o convite de activação. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await approveAccessRequest(session, (await ctx.params).id, await readJson(req, 5_000), appUrl(req)));
  });
}
