import { requireSession } from "@/server/auth";
import { circularSignatureImage } from "@/server/mgmt/document-signatures";
import { handle, noStore } from "@/server/http";

export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const png = await circularSignatureImage((await requireSession(req)).session, (await ctx.params).id);
    return new Response(new Uint8Array(png), { headers: { ...noStore, "Content-Type": "image/png", "X-Content-Type-Options": "nosniff" } });
  });
}
