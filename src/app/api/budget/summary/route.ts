import { currentYear } from "@/lib/utils";
import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { budgetSummary } from "@/server/mgmt/budget";
import { handle, json } from "@/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => json(await budgetSummary((await requireSession(req)).session, Number(req.nextUrl.searchParams.get("year") ?? currentYear()))));
}
