"use client";

import { PenLine } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { useApi } from "@/hooks/use-api";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { apiJson } from "@/lib/api-client";
import { useDemoStore } from "@/store/demo-store";
import { Select } from "@/components/ui/field";
import { pngDataUrl } from "./receipt-actions";
import type { CircularSignatureView } from "./circular-document";

export interface CircularSignatureInfo {
  status: string;
  canApply: boolean;
  signature: { signatureId: string | null; displayName?: string; title?: string; issuedBy?: string; issuedAt?: string } | null;
}
export interface AvailableSignature {
  id: string;
  displayName: string;
  title: string;
  own: boolean;
}

/** Espera que as operações enviadas ao servidor terminem (ex.: gravar o rascunho antes de aplicar a assinatura). */
export async function waitForSync(timeoutMs = 15_000) {
  const t0 = Date.now();
  while (useDemoStore.getState().pending > 0) {
    if (Date.now() - t0 > timeoutMs) throw new Error("O servidor ainda não confirmou a gravação. Tente novamente.");
    await new Promise((r) => setTimeout(r, 120));
  }
}

/** Assinatura gráfica aplicada a uma circular gravada (vista + data URL para o PDF). */
export function useCircularSignature(circularId?: string) {
  const version = useDemoStore((s) => s.version);
  const [info, setInfo] = useState<CircularSignatureInfo | null>(null);
  const [view, setView] = useState<CircularSignatureView | null>(null);
  const [tick, setTick] = useState(0);
  const reload = useCallback(() => setTick((t) => t + 1), []);
  useEffect(() => {
    if (!circularId) return;
    let alive = true;
    apiJson<CircularSignatureInfo>(`/api/circulars/${circularId}/signature`)
      .then(async (i) => {
        if (!alive) return;
        setInfo(i);
        const s = i.signature;
        const src = s?.signatureId ? await pngDataUrl(`/api/circulars/${circularId}/signature/image`) : null;
        if (alive) setView(src && s ? { src, name: s.displayName ?? "", title: s.title ?? "" } : null);
      })
      .catch(() => {
        if (!alive) return;
        // circular ainda não gravada no servidor (rascunho novo)
        setInfo(null);
        setView(null);
      });
    return () => {
      alive = false;
    };
  }, [circularId, version, tick]);
  return { info, view, reload };
}

/** Aplica a assinatura escolhida (ou nenhuma) a uma circular em rascunho já gravada. */
export async function applyCircularSignature(circularId: string, signatureId: string | null) {
  return apiJson(`/api/circulars/${circularId}/signature`, { method: "POST", json: { signatureId } });
}

/**
 * Selecção da ASSINATURA GRÁFICA do responsável autorizado (cadastro de "Assinatura electrónica").
 * Mostra a instrução quando não há assinaturas autorizadas para circulares.
 */
export function CircularSignatureField({ value, onChange, disabled, note }: { value: string; onChange: (id: string) => void; disabled?: boolean; note?: string }) {
  const session = useSession();
  const { data, error } = useApi<{ signatures: AvailableSignature[] }>(can(session?.role, "circulars.issue") ? "/api/signatures/available?use=circulars" : null);
  const list = data?.signatures ?? [];
  return (
    <div className="space-y-1.5 rounded-xl border border-graphite-100 p-3" data-testid="circular-signature-field">
      <label className="flex items-center gap-1.5 text-xs font-medium text-graphite-700" htmlFor="circular-signature">
        <PenLine className="h-3.5 w-3.5" /> Assinatura gráfica do responsável autorizado
      </label>
      <Select id="circular-signature" aria-label="Assinatura gráfica da circular" value={value} onChange={(e) => onChange(e.target.value)} disabled={disabled}>
        <option value="">Sem assinatura gráfica (espaço para assinatura e carimbo)</option>
        {list.map((s) => (
          <option key={s.id} value={s.id}>
            {s.displayName} — {s.title}
            {s.own ? " (a minha)" : ""}
          </option>
        ))}
        {value && !list.some((s) => s.id === value) && <option value={value}>Assinatura aplicada anteriormente</option>}
      </Select>
      {error && <p className="text-xs text-red-700">Não foi possível obter as assinaturas: {error}</p>}
      {data && !list.length && (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-900" data-testid="circular-no-signature">
          Nenhuma assinatura gráfica está autorizada para circulares.{" "}
          {can(session?.role, "signature.manage") ? (
            <>
              Configure em <Link href="/painel/assinatura" className="underline">Assinatura electrónica</Link> → carregar a imagem PNG → marcar “Circulares”.
            </>
          ) : (
            <>Peça ao titular que a configure em “Assinatura electrónica”.</>
          )}
        </p>
      )}
      <p className="text-[11px] text-graphite-500">{note ?? "Imagem da assinatura (não é uma assinatura digital com certificado). Fica fixa quando a circular é publicada."}</p>
    </div>
  );
}
