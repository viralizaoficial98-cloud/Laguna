import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import { requireSession } from "@/server/auth";
import { ActionError } from "@/server/errors";
import { handle } from "@/server/http";
import { assertPageKey, canEditSite } from "@/server/mgmt/site-content";
import { pageDef } from "@/config/site-content";

/**
 * Pré-visualização do rascunho (Draft Mode): só para quem pode editar o conteúdo do site.
 * O destino vem da definição da página (nunca do pedido), para evitar redireccionamentos abertos.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const res = await handle(async () => {
    const { session } = await requireSession(req);
    if (!canEditSite(session)) throw new ActionError("Sem permissão para pré-visualizar o conteúdo do site.", 403);
    assertPageKey(url.searchParams.get("pagina") ?? "");
    return new Response(null, { status: 204 });
  });
  if (res.status !== 204) return res;
  const def = pageDef(url.searchParams.get("pagina")!)!;
  (await draftMode()).enable();
  redirect(def.path);
}
