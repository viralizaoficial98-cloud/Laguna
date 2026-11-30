import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { quarterMapFor } from "@/server/mgmt/expense-maps";
import { handle, json, noStore } from "@/server/http";

/** ?year=&quarter=&basis=competencia|pagamento[&format=csv] — permissão expenses.view. */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const sp = req.nextUrl.searchParams;
    const r = await quarterMapFor((await requireSession(req)).session, sp);
    if (sp.get("format") === "csv") return new Response(r.csv(), { headers: { ...noStore, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${r.name}"` } });
    return json({ map: r.map });
  });
}
