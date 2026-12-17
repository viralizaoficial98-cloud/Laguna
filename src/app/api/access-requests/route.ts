import type { NextRequest } from "next/server";
import { assertSameOrigin, clientIp, requireSession } from "@/server/auth";
import { listAccessRequests, submitAccessRequest } from "@/server/mgmt/access-requests";
import { handle, json, readJson } from "@/server/http";

/** Gestão: lista de pedidos (?estado=pendente|aprovado|rejeitado). */
export async function GET(req: NextRequest) {
  return handle(async () => json(await listAccessRequests((await requireSession(req)).session, req.nextUrl.searchParams.get("estado") ?? undefined)));
}

/** Público: submeter um pedido de acesso. A resposta é sempre a mesma (não revela contas nem duplicados). */
export async function POST(req: Request) {
  return handle(async () => {
    assertSameOrigin(req);
    return json(await submitAccessRequest(await readJson(req, 5_000), clientIp(req)), 202);
  });
}
