"use client";

import { useMemo } from "react";
import { useDemoStore } from "@/store/demo-store";
import { currentQuarter, todayISO } from "@/lib/utils";
import { useBlockCodes } from "@/hooks/use-blocks";
import { computeFinance, financeRowsOf, type FinanceFilter } from "@/domain/finance-summary";

export type { FinanceFilter };

/** Trimestre corrente em Luanda (ex.: "2026-T4") no carregamento do módulo — use `currentQuarter()` para o valor actual. */
export const CURRENT_PERIOD = currentQuarter();

/** Linhas de cálculo das quotas e pagamentos: registos individuais ou, sem acesso a esses módulos, agregados do servidor. */
export function useFinanceRows() {
  const quotas = useDemoStore((s) => s.quotas);
  const payments = useDemoStore((s) => s.payments);
  const apartments = useDemoStore((s) => s.apartments);
  const financeSummary = useDemoStore((s) => s.financeSummary);
  return useMemo(() => financeRowsOf({ quotas, payments, apartments, financeSummary }, todayISO()), [quotas, payments, apartments, financeSummary]);
}

/**
 * Indicadores financeiros TRIMESTRAIS — fonte única para todos os dashboards (ver src/domain/finance-summary.ts).
 * - prevista: quotas emitidas · cobrada: valores validados (inclui parciais)
 * - por cobrar (pendente): remanescente no prazo · dívida vencida: remanescente após a data limite
 */
export function useFinance(filter: FinanceFilter = {}) {
  const blockCodes = useBlockCodes();
  const rows = useFinanceRows();
  const apartments = useDemoStore((s) => s.apartments);
  const expenses = useDemoStore((s) => s.expenses);
  const opsTasks = useDemoStore((s) => s.opsTasks);
  const reservations = useDemoStore((s) => s.reservations);
  const { year, quarter, block, typology } = filter;
  return useMemo(
    () => computeFinance({ ...rows, apartments, expenses, opsTasks, reservations, blockCodes }, { year, quarter, block, typology }, currentQuarter()),
    [rows, apartments, expenses, opsTasks, reservations, blockCodes, year, quarter, block, typology],
  );
}
