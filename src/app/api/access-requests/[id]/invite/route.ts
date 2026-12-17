import { appUrl, assertSameOrigin, requireSession } from "@/server/auth";
import { sendInvite } from "@/server/mgmt/access-requests";
import { handle, json, readJson } from "@/server/http";

/** Reenviar o convite de activação ({ manual: true } devolve a ligação para entrega presencial, se não for enviada). */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const b = await readJson<{ manual?: boolean }>(req, 1_000);
    return json(await sendInvite(session, (await ctx.params).id, appUrl(req), { manual: !!b.manual }));
  });
}
