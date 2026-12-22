import { requireSession } from "@/server/auth";
import { listSitePages } from "@/server/mgmt/site-content";
import { handle, json } from "@/server/http";

/** Estado das páginas do site (rascunho por publicar, última publicação). */
export async function GET(req: Request) {
  return handle(async () => json({ pages: await listSitePages((await requireSession(req)).session) }));
}
