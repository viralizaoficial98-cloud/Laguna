"use client";

import { useMemo } from "react";
import { useDemoStore } from "@/store/demo-store";
import { compareBlockCodes } from "@/lib/blocks";

export { compareBlockCodes };

/**
 * Blocos do cadastro (persistente) para selectores e filtros.
 * - `codes`: todos os blocos registados + blocos ainda referidos por fracções (referências históricas)
 * - `activeCodes`: blocos activos (para registar novas fracções)
 */
export function useBlocks() {
  const blocks = useDemoStore((s) => s.blocks);
  const apartments = useDemoStore((s) => s.apartments);
  return useMemo(() => {
    const sorted = [...blocks].sort((a, b) => compareBlockCodes(a.code, b.code));
    const codes = Array.from(new Set([...sorted.map((b) => b.code), ...apartments.map((a) => a.block)])).sort(compareBlockCodes);
    const activeCodes = sorted.filter((b) => b.active).map((b) => b.code);
    return { blocks: sorted, codes, activeCodes };
  }, [blocks, apartments]);
}

/** Códigos de bloco (cadastro + referências históricas das fracções), ordenados. */
export function useBlockCodes() {
  return useBlocks().codes;
}
