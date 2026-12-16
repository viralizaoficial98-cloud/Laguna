import { assertSameOrigin, requireSession } from "@/server/auth";
import { listReminders, sendQuotaReminder } from "@/server/mgmt/reminders";
import { handle, json, readJson } from "@/server/http";

export async function GET(req: Request) {
  return handle(async () => json({ reminders: await listReminders((await requireSession(req)).session) }));
}

/** Enviar lembrete de quota ({ quotaId, clientKey }) — devolve o estado real do envio. */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    return json(await sendQuotaReminder(session, await readJson(req, 2_000)));
  });
}
