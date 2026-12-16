import { assertSameOrigin, requireSession } from "@/server/auth";
import { issueReceipt, receiptInfo } from "@/server/mgmt/document-signatures";
import { handle, json, readJson } from "@/server/http";

/** Estado do recibo (versão emitida ou por emitir) e assinaturas gráficas disponíveis. */
export async function GET(req: Request, ctx: { params: Promise<{ paymentId: string }> }) {
  return handle(async () => json(await receiptInfo((await requireSession(req)).session, (await ctx.params).paymentId)));
}

/** Emite (fixa) a versão do recibo com a assinatura escolhida ({ signatureId } ou null = sem assinatura gráfica). */
export async function POST(req: Request, ctx: { params: Promise<{ paymentId: string }> }) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    const b = await readJson<{ signatureId?: string | null }>(req, 2_000);
    return json(await issueReceipt(session, (await ctx.params).paymentId, { signatureId: b.signatureId }));
  });
}
