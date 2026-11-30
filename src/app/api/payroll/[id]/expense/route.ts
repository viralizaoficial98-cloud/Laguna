import { assertSameOrigin, requireSession } from "@/server/auth";
import { linkSheetExpense } from "@/server/mgmt/staff";
import { handle, json, readJson } from "@/server/http";

/** Vincular / criar / desvincular o lançamento de despesa que paga a folha. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await linkSheetExpense(session, (await ctx.params).id, await readJson(req, 5_000)));
  });
}
