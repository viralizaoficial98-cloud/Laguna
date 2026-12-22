import { publicBlocks, publicFractions } from "@/server/mgmt/access-requests";
import { handle, json } from "@/server/http";

/** Público: blocos activos e números das fracções cadastradas (sem nomes, ocupação ou dívidas). */
export async function GET() {
  return handle(async () => {
    const [blocks, fractions] = await Promise.all([publicBlocks(), publicFractions()]);
    return json({ blocks, fractions });
  });
}
