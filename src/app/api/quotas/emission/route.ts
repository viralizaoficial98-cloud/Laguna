import { assertSameOrigin, requireSession } from "@/server/auth";
import { emissionStatus, emitDueQuotas } from "@/server/jobs/quota-emission";
import { requirePerm } from "@/server/mgmt/common";
import { handle, json } from "@/server/http";

/** Estado da emissão automática (últimas execuções, trimestre corrente em Luanda). */
export async function GET(req: Request) {
  return handle(async () => {
    const { session } = await requireSession(req);
    requirePerm(session, "quotas.manage");
    return json(await emissionStatus());
  });
}

/** Executar agora a emissão devida (recuperação manual autorizada; mesma regra da execução agendada). */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    const { session } = await requireSession(req);
    requirePerm(session, "quotas.manage");
    return json(await emitDueQuotas({ trigger: "manual", by: session }));
  });
}
