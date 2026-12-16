"use client";

import { Download, Eye, PenLine } from "lucide-react";
import Link from "next/link";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import type { ReceiptData } from "@/lib/finance-docs";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { apiJson } from "@/lib/api-client";
import { formatDateTime } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";

interface Snapshot {
  signatureId: string | null;
  displayName?: string;
  title?: string;
  issuedBy?: string;
  issuedAt?: string;
  legacy?: boolean;
}
interface Info {
  receiptNumber: string;
  issued: Snapshot | null;
  signers?: { id: string; displayName: string; title: string; own: boolean }[];
  canChoose: boolean;
}

/** PNG servido pela API → data URL para o jsPDF (null quando não existe). */
export async function pngDataUrl(url: string): Promise<string | null> {
  const res = await fetch(url, { cache: "no-store" });
  if (!res.ok) return null;
  const blob = await res.blob();
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result));
    r.onerror = reject;
    r.readAsDataURL(blob);
  });
}

const NONE = "__sem";

/**
 * Fluxo do recibo de pagamento com ASSINATURA GRÁFICA do responsável autorizado:
 * - gestão (receipts.issue): escolhe a assinatura autorizada (ou "sem assinatura gráfica"), pré-visualiza e emite;
 * - morador: descarrega a versão emitida (a primeira emissão usa a assinatura autorizada mais recente);
 * - a versão emitida fica fixa (assinatura, nome e cargo) — os recibos anteriores mantêm-se como foram emitidos.
 */
export function ReceiptActions({ paymentId, data, className }: { paymentId: string; data: Omit<ReceiptData, "signature">; className?: string }) {
  const session = useSession();
  const [info, setInfo] = useState<Info | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [choice, setChoice] = useState<string>("");
  const [busy, setBusy] = useState(false);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    apiJson<Info>(`/api/receipts/${paymentId}`)
      .then((i) => {
        if (!alive) return;
        setInfo(i);
        setChoice(i.signers?.[0]?.id ?? NONE);
      })
      .catch((e) => alive && setError(e instanceof Error ? e.message : "Erro"));
    return () => {
      alive = false;
    };
  }, [paymentId]);

  const graphicFor = async (snap: Snapshot | null, previewId?: string) => {
    if (previewId && previewId !== NONE) {
      const s = info?.signers?.find((x) => x.id === previewId);
      const image = await pngDataUrl(`/api/signatures/${previewId}/image?use=receipts`);
      return image && s ? { image, name: s.displayName, title: s.title } : null;
    }
    if (!snap?.signatureId) return null;
    const image = await pngDataUrl(`/api/receipts/${paymentId}/signature`);
    return image ? { image, name: snap.displayName ?? "", title: snap.title ?? "" } : null;
  };

  /** Emite (fixa) a versão do recibo, se ainda não estiver emitida, e devolve-a. */
  const ensureIssued = async (): Promise<Snapshot> => {
    if (info?.issued) return info.issued;
    const body = info?.canChoose ? { signatureId: choice === NONE ? null : choice } : {};
    const r = await apiJson<{ issued: Snapshot }>(`/api/receipts/${paymentId}`, { method: "POST", json: body });
    setInfo((i) => (i ? { ...i, issued: r.issued } : i));
    return r.issued;
  };

  const run = async (kind: "preview" | "download") => {
    if (busy) return;
    setBusy(true);
    try {
      const m = await import("@/lib/finance-docs");
      if (kind === "preview") {
        // a pré-visualização da gestão não fixa a versão; a do morador mostra a versão emitida
        const snap = info?.issued ?? (info?.canChoose ? null : await ensureIssued());
        const graphic = await graphicFor(snap, !snap && info?.canChoose ? choice : undefined);
        setPreviewUrl(await m.receiptPdfUrl({ ...data, signature: graphic }));
      } else {
        const snap = await ensureIssued();
        await m.downloadReceipt({ ...data, signature: await graphicFor(snap) });
        toast.success(snap.signatureId ? `Recibo ${data.receiptNumber} com assinatura gráfica de ${snap.displayName}` : `Recibo ${data.receiptNumber} sem assinatura gráfica`);
      }
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Não foi possível gerar o recibo.");
    } finally {
      setBusy(false);
    }
  };

  if (error) return <p className="text-xs text-red-700">Recibo indisponível: {error}</p>;
  const issued = info?.issued;
  const noSigners = info?.canChoose && !issued && !(info.signers ?? []).length;

  return (
    <div className={className} data-testid="receipt-actions">
      {info?.canChoose && !issued && (
        <div className="mb-2 space-y-1.5">
          <label className="block text-xs font-medium text-graphite-700" htmlFor={`sig-${paymentId}`}>
            Assinatura gráfica do responsável autorizado
          </label>
          <Select id={`sig-${paymentId}`} value={choice} onChange={(e) => setChoice(e.target.value)} aria-label="Assinatura gráfica do recibo">
            {(info.signers ?? []).map((s) => (
              <option key={s.id} value={s.id}>
                {s.displayName} — {s.title}
              </option>
            ))}
            <option value={NONE}>Sem assinatura gráfica (espaço para assinatura manual)</option>
          </Select>
          {noSigners && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="receipt-no-signature">
              <PenLine className="mr-1 inline h-3.5 w-3.5" />
              Nenhuma assinatura gráfica está autorizada para recibos. O recibo será emitido com o espaço para assinatura manual.{" "}
              {can(session?.role, "signature.manage") ? (
                <>
                  Para configurar: <Link href="/painel/assinatura" className="underline">Assinatura electrónica</Link> → carregar a imagem → marcar “Recibos de pagamento”.
                </>
              ) : (
                <>Peça ao Administrador ou ao Gestor Operacional que configure a assinatura em “Assinatura electrónica”.</>
              )}
            </p>
          )}
        </div>
      )}
      {issued && (
        <p className="mb-2 text-xs text-graphite-600" data-testid="receipt-issued">
          {issued.legacy
            ? "Recibo emitido antes da assinatura gráfica — mantém-se como foi emitido."
            : `Versão emitida${issued.issuedAt ? ` em ${formatDateTime(issued.issuedAt)}` : ""}${issued.issuedBy ? ` por ${issued.issuedBy}` : ""} · ${issued.signatureId ? `assinatura gráfica de ${issued.displayName} (${issued.title})` : "sem assinatura gráfica"}.`}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="outline" size="sm" onClick={() => void run("preview")} disabled={!info || busy}>
          <Eye className="h-4 w-4" /> Pré-visualizar recibo
        </Button>
        <Button size="sm" onClick={() => void run("download")} disabled={!info || busy} loading={busy}>
          <Download className="h-4 w-4" /> {issued || !info?.canChoose ? "Recibo PDF" : "Emitir e descarregar"}
        </Button>
      </div>
      <Modal
        open={!!previewUrl}
        onClose={() => {
          if (previewUrl) URL.revokeObjectURL(previewUrl);
          setPreviewUrl(null);
        }}
        size="xl"
        title={`Recibo N.º ${data.receiptNumber}`}
        description={issued ? "Versão emitida" : "Pré-visualização — a versão só fica fixa ao emitir"}
      >
        {previewUrl && <iframe src={previewUrl} title={`Recibo ${data.receiptNumber}`} className="h-[70vh] w-full rounded-xl border border-graphite-100" />}
      </Modal>
    </div>
  );
}

/** Descarregar a versão emitida do recibo (morador): a primeira emissão fixa a assinatura autorizada. */
export async function downloadIssuedReceipt(paymentId: string, data: Omit<ReceiptData, "signature">) {
  const r = await apiJson<{ issued: Snapshot }>(`/api/receipts/${paymentId}`, { method: "POST", json: {} });
  const image = r.issued.signatureId ? await pngDataUrl(`/api/receipts/${paymentId}/signature`) : null;
  const m = await import("@/lib/finance-docs");
  await m.downloadReceipt({ ...data, signature: image ? { image, name: r.issued.displayName ?? "", title: r.issued.title ?? "" } : null });
}
