import { assertSameOrigin, requireSession } from "@/server/auth";
import { getWorker, saveWorker, type WorkerInput } from "@/server/mgmt/staff";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => json(await getWorker((await requireSession(req)).session, (await ctx.params).id)));
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await saveWorker(session, (await ctx.params).id, await readJson<WorkerInput>(req, 10_000)));
  });
}
