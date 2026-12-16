import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { previewSignatureImage, type SignatureUse } from "@/server/mgmt/document-signatures";
import { handle, noStore } from "@/server/http";

/** Pré-visualização de uma assinatura gráfica autorizada para ?use=receipts|circulars. */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const png = await previewSignatureImage((await requireSession(req)).session, (await ctx.params).id, (req.nextUrl.searchParams.get("use") ?? "receipts") as SignatureUse);
    return new Response(new Uint8Array(png), { headers: { ...noStore, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" } });
  });
}
