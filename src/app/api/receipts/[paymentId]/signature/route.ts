import { requireSession } from "@/server/auth";
import { receiptSignatureImage } from "@/server/mgmt/document-signatures";
import { handle, noStore } from "@/server/http";

/** Imagem da assinatura gráfica da versão emitida do recibo (apenas a quem pode ver o recibo). */
export async function GET(req: Request, ctx: { params: Promise<{ paymentId: string }> }) {
  return handle(async () => {
    const png = await receiptSignatureImage((await requireSession(req)).session, (await ctx.params).paymentId);
    return new Response(new Uint8Array(png), { headers: { ...noStore, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" } });
  });
}
