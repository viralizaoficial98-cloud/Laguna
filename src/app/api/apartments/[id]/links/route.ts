import { requireSession } from "@/server/auth";
import { getApartmentLinks } from "@/server/mgmt/holders";
import { handle, json } from "@/server/http";

/** Vínculos de uma fracção (contagens, sem valores financeiros) — mostrados antes de desactivar ou eliminar. */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => json(await getApartmentLinks((await requireSession(req)).session, (await ctx.params).id)));
}
