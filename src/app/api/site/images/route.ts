import { assertSameOrigin, requireSession } from "@/server/auth";
import { ActionError } from "@/server/errors";
import { MAX_FILE_BYTES, saveFile } from "@/server/files";
import { imageSize } from "@/server/image-size";
import { handle, json } from "@/server/http";
import { requirePerm } from "@/server/mgmt/common";

const IMAGE_SIGNATURE = (b: Buffer) =>
  (b[0] === 0x89 && b.subarray(1, 4).toString("latin1") === "PNG") || (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) || (b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP");

/** Carrega uma imagem para o site público (JPG, PNG ou WEBP; a assinatura do ficheiro é verificada). */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    requirePerm(session, "site.content.edit");
    if (Number(req.headers.get("content-length") ?? 0) > MAX_FILE_BYTES + 64 * 1024) throw new ActionError("Imagem demasiado grande.", 413);
    const form = await req.formData();
    const file = form.get("file");
    if (!(file instanceof File)) throw new ActionError("Imagem em falta.", 400);
    const buf = Buffer.from(await file.arrayBuffer());
    if (!IMAGE_SIGNATURE(buf)) throw new ActionError("Formato não suportado. Utilize JPG, PNG ou WEBP.", 415);
    const size = imageSize(buf);
    if (!size || size.width < 1 || size.height < 1) throw new ActionError("Não foi possível ler as dimensões da imagem.", 415);
    if (size.width > 12000 || size.height > 12000) throw new ActionError("Imagem com dimensões excessivas (máximo 12 000 px).", 413);
    const saved = await saveFile(buf, file.name, session, null, { category: "site" });
    return json({ id: saved.id, src: `/api/site/images/${saved.id}`, name: saved.name, size: saved.size, ...size }, 201);
  });
}
