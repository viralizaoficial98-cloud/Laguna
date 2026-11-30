import { requireSession } from "@/server/auth";
import { sheetCsv } from "@/server/mgmt/staff";
import { handle, noStore } from "@/server/http";

/** Exportação CSV da folha (detalhe salarial: apenas perfis com payroll.view). */
export async function GET(req: Request, ctx: { params: Promise<{ id: string }> }) {
  return handle(async () => {
    const { name, csv } = await sheetCsv((await requireSession(req)).session, (await ctx.params).id);
    return new Response(csv, { headers: { ...noStore, "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"` } });
  });
}
