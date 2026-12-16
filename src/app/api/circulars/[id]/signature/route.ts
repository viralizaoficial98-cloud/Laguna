import { assertSameOrigin, requireSession } from "@/server/auth";
import { applyCircularSignature, circularSignatureInfo } from "@/server/mgmt/document-signatures";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => json(await circularSignatureInfo((await requireSession(req)).session, (await ctx.params).id)));
}

/** Aplica ({ signatureId }) ou retira ({ signatureId: null }) a assinatura gráfica de uma circular em rascunho. */
export async function POST(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const b = await readJson<{ signatureId?: string | null }>(req, 2_000);
    return json(await applyCircularSignature(session, (await ctx.params).id, b.signatureId ?? null));
  });
}
