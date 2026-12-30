import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { declarationPdf, previewDeclarationPdf } from "@/server/mgmt/declarations";
import { handle } from "@/server/http";

const headers = (name: string, cache: string) => ({
  "Content-Type": "application/pdf",
  "Content-Disposition": `inline; filename*=UTF-8''${encodeURIComponent(name)}`,
  "Cache-Control": cache,
  "X-Content-Type-Options": "nosniff",
  "Content-Security-Policy": "default-src 'none'; sandbox",
});

/**
 * PDF da declaração. Sem parâmetros: o PDF emitido (gestão, ou o morador requerente/titular depois de emitido).
 * `?previa=com_assinatura|sem_assinatura`: pré-visualização (só gestão, antes da emissão; nada é gravado).
 */
export async function GET(req: NextRequest, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { session } = await requireSession(req);
    const { id } = await ctx.params;
    const previa = req.nextUrl.searchParams.get("previa");
    if (previa) {
      const r = await previewDeclarationPdf(session, id, previa === "sem_assinatura" ? "sem_assinatura" : "com_assinatura", req);
      return new Response(new Uint8Array(r.pdf), { headers: headers(r.name, "no-store") });
    }
    const r = await declarationPdf(session, id);
    return new Response(new Uint8Array(r.data), { headers: headers(r.name, "private, no-store") });
  });
}
