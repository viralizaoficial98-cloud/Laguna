import type { NextRequest } from "next/server";
import { requireSession } from "@/server/auth";
import { availableSignatures, type SignatureUse } from "@/server/mgmt/document-signatures";
import { handle, json } from "@/server/http";

/** Assinaturas gráficas autorizadas pelos titulares para ?use=receipts|circulars. */
export async function GET(req: NextRequest) {
  return handle(async () => json({ signatures: await availableSignatures((await requireSession(req)).session, (req.nextUrl.searchParams.get("use") ?? "") as SignatureUse) }));
}
