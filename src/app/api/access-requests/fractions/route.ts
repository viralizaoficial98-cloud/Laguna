import { publicFractions } from "@/server/mgmt/access-requests";
import { handle, json } from "@/server/http";

/** Público: blocos e números das fracções cadastradas (sem nomes, ocupação ou dívidas). */
export async function GET() {
  return handle(async () => json({ fractions: await publicFractions() }));
}
