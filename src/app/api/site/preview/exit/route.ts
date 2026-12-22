import { draftMode } from "next/headers";
import { redirect } from "next/navigation";
import { pageDef } from "@/config/site-content";

/** Termina a pré-visualização e volta ao editor da página. */
export async function POST(req: Request) {
  (await draftMode()).disable();
  const key = new URL(req.url).searchParams.get("pagina") ?? "";
  redirect(pageDef(key) ? `/painel/site/${key}` : "/");
}
