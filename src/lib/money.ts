/**
 * Aritmética monetária exacta em Kwanza (Kz) com duas casas decimais.
 *
 * Os montantes do domínio são números JavaScript com, no máximo, duas casas decimais (gravados em
 * DECIMAL(14,2)). Todas as somas e diferenças são feitas em cêntimos inteiros para evitar erros de
 * vírgula flutuante (ex.: 0,1 + 0,2). Arredondamento: meio cêntimo para longe de zero (igual ao ROUND do Excel).
 */

/** Valor → cêntimos inteiros (arredonda meio cêntimo para longe de zero). */
export function toCents(v: number | string | null | undefined): number {
  const n = typeof v === "string" ? Number(v.replace(",", ".")) : Number(v ?? 0);
  if (!Number.isFinite(n)) return 0;
  const scaled = Number((Math.abs(n) * 100).toFixed(6));
  return Math.sign(n) * Math.round(scaled);
}

export const fromCents = (c: number) => c / 100;

/** Arredonda a duas casas decimais (Kz). */
export const roundKz = (v: number | string | null | undefined) => fromCents(toCents(v));

/** Soma exacta. */
export function sumKz(values: (number | null | undefined)[]): number {
  return fromCents(values.reduce<number>((a, v) => a + toCents(v), 0));
}

/** Diferença exacta a − b. */
export const subKz = (a: number | null | undefined, b: number | null | undefined) => fromCents(toCents(a) - toCents(b));

/**
 * Líquido calculado de uma despesa: valor base + IVA − retenção (cada parcela já arredondada a cêntimos).
 * O líquido efectivamente pago pode diferir por arredondamento no ficheiro de origem — ver `netDifference`.
 */
export function netOf(amount: number, vat = 0, withholding = 0): number {
  return fromCents(toCents(amount) + toCents(vat) - toCents(withholding));
}

/** Diferença entre o líquido registado e o calculado (0 quando coincidem). */
export function netDifference(e: { amount: number; vat?: number; withholding?: number; netAmount?: number }): number {
  if (e.netAmount === undefined || e.netAmount === null) return 0;
  return subKz(e.netAmount, netOf(e.amount, e.vat ?? 0, e.withholding ?? 0));
}

/** true quando o valor tem, no máximo, duas casas decimais. */
export function isKz(v: number) {
  return Number.isFinite(v) && Math.abs(toCents(v) - v * 100) < 1e-6;
}

const kz2 = new Intl.NumberFormat("pt-AO", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** "1 786 415,34 Kz" — formato dos mapas (duas casas decimais). */
export function formatKz2(v: number) {
  return `${kz2.format(roundKz(v))} Kz`;
}

/** Número sem unidade com duas casas ("1 786 415,34"), para colunas de tabelas. */
export function formatNum2(v: number) {
  return kz2.format(roundKz(v));
}
