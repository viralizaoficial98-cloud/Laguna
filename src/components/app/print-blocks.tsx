"use client";

import Image from "next/image";
import { formatLongDatePT, todayISO } from "@/lib/utils";

/** Cabeçalho dos documentos impressos (mapas e folhas salariais) — logótipo, título e "Visto". */
export function PrintHeader({ title, subtitle }: { title: string; subtitle?: string }) {
  return (
    <div className="mb-4 hidden items-start justify-between gap-6 print:flex">
      <Image src="/images/brand/logo-laguna.png" alt="Residencial Laguna" width={140} height={48} className="h-12 w-auto" />
      <div className="flex-1 text-center">
        <p className="text-base font-bold tracking-wide text-black uppercase">{title}</p>
        {subtitle && <p className="text-xs text-black">{subtitle}</p>}
      </div>
      <div className="w-44 text-right text-xs text-black">
        Visto
        <div className="mt-6 border-t border-black" />
      </div>
    </div>
  );
}

/** Rodapé com local/data e espaços de assinatura ("Elaborado por", "Visto", validação). */
export function SignatureBlock({ preparedBy, labels = ["Elaborado por", "Visto"] }: { preparedBy?: string; labels?: string[] }) {
  return (
    <div className="mt-8 break-inside-avoid text-sm text-graphite-800 print:text-black">
      <p>Luanda, aos {formatLongDatePT(todayISO())}</p>
      <div className="mt-8 grid gap-8" style={{ gridTemplateColumns: `repeat(${labels.length}, minmax(0, 1fr))` }}>
        {labels.map((l, i) => (
          <div key={l} className="text-center">
            <div className="h-10" />
            <div className="border-t border-graphite-400 pt-1 print:border-black">{l}</div>
            {i === 0 && preparedBy && <p className="text-xs text-graphite-500 print:text-black">{preparedBy}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

/** Estilos de impressão em A4 horizontal (tabelas largas). */
export function LandscapePrint() {
  return <style>{`@media print { @page { size: A4 landscape; margin: 10mm; } main, .print-root { padding: 0 !important; } .print-table { font-size: 9px; } .print-table td, .print-table th { padding: 2px 4px !important; } }`}</style>;
}
