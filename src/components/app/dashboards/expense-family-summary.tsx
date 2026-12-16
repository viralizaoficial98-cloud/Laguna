"use client";

import Link from "next/link";
import { useMemo } from "react";
import { useDemoStore } from "@/store/demo-store";
import { familyTotals, UNCLASSIFIED_ID } from "@/domain/expense-maps";
import { formatKz2, sumKz } from "@/lib/money";
import { expenseIndicators } from "@/domain/finance-indicators";
import { parseQuarter } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

/**
 * Resumo das despesas por família (mesmos lançamentos e filtros ano/trimestre do dashboard).
 * Cada total liga à lista de Despesas que o compõe. Pagas vs. por pagar segundo os estados existentes.
 */
export function ExpenseFamilySummary({ year, quarter }: { year: number; quarter?: number }) {
  const expenses = useDemoStore((s) => s.expenses);
  const classes = useDemoStore((s) => s.expenseClasses);
  const periodParam = quarter ? `${year}-T${quarter}` : String(year);
  const scoped = useMemo(
    () =>
      expenses.filter((e) => {
        if (e.status === "anulada") return false;
        const p = parseQuarter(e.period);
        return p.year === year && (!quarter || p.quarter === quarter);
      }),
    [expenses, year, quarter],
  );
  const families = useMemo(() => familyTotals(scoped, classes), [scoped, classes]);
  // pagas / por pagar: mesma função dos cartões do dashboard (src/domain/finance-indicators.ts)
  const ind = useMemo(() => expenseIndicators(expenses, { year, quarter }), [expenses, year, quarter]);
  const { paid, due } = ind;
  const total = sumKz(families.map((f) => f.net));
  const link = (extra: string) => `/painel/despesas?periodo=${periodParam}${extra}`;
  return (
    <Card>
      <CardHeader
        title="Despesas por família"
        description={`Líquido por competência · ${quarter ? `${quarter}.º trimestre ` : ""}${year} · inclui lançamentos por classificar`}
        action={
          <Link href={`/painel/despesas/mapas${quarter ? `?ano=${year}&trimestre=${quarter}` : ""}`} className="text-xs font-medium text-navy-700 underline">
            Mapas
          </Link>
        }
      />
      <div className="grid grid-cols-3 gap-2 border-b border-graphite-100 px-5 py-3 text-sm">
        <Link href={link("")} className="rounded-xl bg-graphite-50 px-3 py-2 hover:bg-graphite-100">
          <span className="block text-[11px] text-graphite-500 uppercase">Total</span>
          <strong className="tabular-nums" data-testid="fam-total">{formatKz2(total)}</strong>
        </Link>
        <Link href={link("&estado=paga")} className="rounded-xl bg-emerald-50 px-3 py-2 hover:bg-emerald-100">
          <span className="block text-[11px] text-emerald-800 uppercase">Pagas</span>
          <strong className="tabular-nums">{formatKz2(paid)}</strong>
        </Link>
        <Link href={link("&estado=por_pagar")} className="rounded-xl bg-amber-50 px-3 py-2 hover:bg-amber-100">
          <span className="block text-[11px] text-amber-800 uppercase">Por pagar</span>
          <strong className="tabular-nums">{formatKz2(due)}</strong>
        </Link>
      </div>
      <ul className="divide-y divide-graphite-100 text-sm">
        {families.map((f) => (
          <li key={f.id}>
            <Link href={link(`&familia=${f.id === UNCLASSIFIED_ID ? "__por_classificar" : f.id}`)} className="flex items-center justify-between gap-3 px-5 py-2 hover:bg-graphite-50">
              <span className="min-w-0">
                <span className="font-medium text-navy-900">{f.name}</span>
                {f.id === UNCLASSIFIED_ID && (
                  <Badge tone="gold" className="ml-1">
                    pendente
                  </Badge>
                )}
                <span className="block truncate text-xs text-graphite-500">{f.subfamilies.map((s) => s.name).join(" · ")}</span>
              </span>
              <span className="shrink-0 text-right tabular-nums">
                {formatKz2(f.net)}
                <span className="block text-xs text-graphite-500">{f.count} lanç.</span>
              </span>
            </Link>
          </li>
        ))}
        {!families.length && <li className="px-5 py-4 text-graphite-500">Sem despesas no período.</li>}
      </ul>
    </Card>
  );
}
