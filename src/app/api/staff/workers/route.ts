import { assertSameOrigin, requireSession } from "@/server/auth";
import { listWorkers, saveWorker, type WorkerInput } from "@/server/mgmt/staff";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request) {
  return handle(async () => json({ workers: await listWorkers((await requireSession(req)).session) }));
}

export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await saveWorker(session, null, await readJson<WorkerInput>(req, 10_000)), 201);
  });
}
