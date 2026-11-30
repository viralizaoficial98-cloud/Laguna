import { requireSession } from "@/server/auth";
import { linkableExpenses } from "@/server/mgmt/staff";
import { handle, json } from "@/server/http";

export async function GET(req: Request) {
  return handle(async () => json({ expenses: await linkableExpenses((await requireSession(req)).session) }));
}
