import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { listEligibleHolders } from "@/server/mgmt/declarations";
import { handle, json } from "@/server/http";

/** Titulares elegíveis da fracção (moradores/titulares associados) para o campo «Titular da declaração». */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const { session } = await requireSession(req);
    const p = req.nextUrl.searchParams;
    return json(await listEligibleHolders(session, p.get("apartmentId") ?? "", p.get("typeCode") ?? undefined));
  });
}
