import { assertSameOrigin, requireSession } from "@/server/auth";
import { rejectAccessRequest } from "@/server/mgmt/access-requests";
import { handle, json, readJson } from "@/server/http";

export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const b = await readJson<{ reason?: string }>(req, 3_000);
    return json(await rejectAccessRequest(session, (await ctx.params).id, b.reason ?? ""));
  });
}
