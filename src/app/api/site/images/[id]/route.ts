import { readFile } from "node:fs/promises";
import path from "node:path";
import { getSession } from "@/server/auth";
import { prisma } from "@/server/db";
import { ActionError } from "@/server/errors";
import { storageDir } from "@/server/files";
import { handle } from "@/server/http";
import { canEditSite, isPublishedImage } from "@/server/mgmt/site-content";

/**
 * Imagens do site público carregadas no painel. São públicas quando fazem parte da versão publicada;
 * as imagens ainda só em rascunho são visíveis apenas para quem edita o conteúdo (pré-visualização).
 */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { id } = await ctx.params;
    if (!/^fil_[A-Za-z0-9_-]{8,40}$/.test(id)) throw new ActionError("Imagem inexistente.", 404);
    const f = await prisma.storedFile.findUnique({ where: { id } });
    if (!f || f.category !== "site" || !f.mime.startsWith("image/")) throw new ActionError("Imagem inexistente.", 404);
    const published = await isPublishedImage(id);
    if (!published) {
      const s = await getSession(req);
      if (!canEditSite(s?.session)) throw new ActionError("Imagem inexistente.", 404);
    }
    const abs = path.join(/* turbopackIgnore: true */ storageDir(), f.storagePath);
    if (!abs.startsWith(storageDir())) throw new ActionError("Caminho inválido.", 400);
    const data = await readFile(abs).catch(() => {
      throw new ActionError("A imagem não está disponível no armazenamento.", 410);
    });
    return new Response(new Uint8Array(data), {
      headers: {
        "Content-Type": f.mime,
        "Content-Length": String(f.size),
        "Cache-Control": published ? "public, max-age=3600" : "private, no-store",
        "X-Content-Type-Options": "nosniff",
        "Content-Security-Policy": "default-src 'none'; sandbox",
      },
    });
  });
}
