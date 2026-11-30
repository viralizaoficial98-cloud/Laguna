import { assertSameOrigin, requireSession } from "@/server/auth";
import { deleteSheet, getSheet, saveSheet, type SheetLineInput } from "@/server/mgmt/staff";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => json(await getSheet((await requireSession(req)).session, (await ctx.params).id)));
}

export async function PATCH(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await saveSheet(session, (await ctx.params).id, await readJson<{ notes?: string; lines?: SheetLineInput[] }>(req, 300_000)));
  });
}

export async function DELETE(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await deleteSheet(session, (await ctx.params).id));
  });
}
