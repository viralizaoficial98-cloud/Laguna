/** Ordena códigos de bloco: numéricos por valor ("01" < "2" < "10"), depois os alfanuméricos. */
export function compareBlockCodes(a: string, b: string) {
  const na = /^\d+$/.test(a);
  const nb = /^\d+$/.test(b);
  if (na && nb) return Number(a) - Number(b) || a.localeCompare(b);
  if (na !== nb) return na ? -1 : 1;
  return a.localeCompare(b);
}
