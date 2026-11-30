import { requireSession } from "@/server/auth";
import { listTeams } from "@/server/mgmt/staff";
import { handle, json } from "@/server/http";

export async function GET(req: Request) {
  return handle(async () => json({ teams: await listTeams((await requireSession(req)).session) }));
}
