import type { NextRequest } from "next/server";
import { assertSameOrigin, requireSession } from "@/server/auth";
import { createSheet, listSheets } from "@/server/mgmt/staff";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: NextRequest) {
  return handle(async () => {
    const y = req.nextUrl.searchParams.get("year");
    return json({ sheets: await listSheets((await requireSession(req)).session, y ? Number(y) : undefined) });
  });
}

export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await createSheet(session, await readJson(req, 5_000)), 201);
  });
}
