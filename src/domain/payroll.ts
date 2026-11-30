/**
 * Folhas salariais — campos confirmados nas folhas anexadas (Agosto/2026) e conferência ARITMÉTICA.
 *
 * Nesta fase os valores (incluindo IRT e INSS) são apurados no Primavera e registados no portal.
 * O portal NÃO calcula impostos nem contribuições: apenas soma as parcelas e assinala diferenças
 * para conferência. As regras fiscais e o tratamento do "remanescente" ficam por validar com o cliente.
 */
import { fromCents, toCents } from "@/lib/money";

export const PAYROLL_FIELDS = [
  { key: "baseSalary", label: "Salário base", short: "Base" },
  { key: "absenceDeduction", label: "Faltas / descontos disciplinares", short: "Faltas" },
  { key: "bonuses", label: "Prémios", short: "Prémios" },
  { key: "holidaySubsidy", label: "Subsídio de férias", short: "Sub. férias" },
  { key: "christmasSubsidy", label: "Subsídio de Natal", short: "Sub. Natal" },
  { key: "overtime", label: "Horas extra", short: "H. extra" },
  { key: "otherSubsidies", label: "Outros subsídios (chefia, …)", short: "Outros sub." },
  { key: "grossSalary", label: "Salário ilíquido", short: "Ilíquido" },
  { key: "irtBase", label: "Matéria colectável (IRT)", short: "MC IRT" },
  { key: "irt", label: "Desconto de IRT", short: "IRT" },
  { key: "inssWorker", label: "INSS do trabalhador", short: "INSS trab." },
  { key: "inssEmployer", label: "INSS da entidade empregadora", short: "INSS ent." },
  { key: "remainder", label: "Remanescente", short: "Remanesc." },
  { key: "advances", label: "Vales / adiantamentos", short: "Adiant." },
  { key: "netPay", label: "Líquido a pagar", short: "Líquido" },
] as const;

export type PayrollField = (typeof PAYROLL_FIELDS)[number]["key"];
export type PayrollValues = Record<PayrollField, number>;

export interface PayrollLineView extends PayrollValues {
  id?: string;
  workerId: string;
  workerName: string;
  jobTitle: string;
  position: number;
  notes?: string;
}

export const PAYROLL_TEAMS_DEFAULT = ["Administração", "Limpeza", "Segurança"];

export const emptyValues = (): PayrollValues => Object.fromEntries(PAYROLL_FIELDS.map((f) => [f.key, 0])) as PayrollValues;

/** Ilíquido pela soma das parcelas: base − faltas + prémios + subsídios + horas extra. */
export function grossFromParts(v: PayrollValues) {
  return fromCents(toCents(v.baseSalary) - toCents(v.absenceDeduction) + toCents(v.bonuses) + toCents(v.holidaySubsidy) + toCents(v.christmasSubsidy) + toCents(v.overtime) + toCents(v.otherSubsidies));
}

/** Líquido de conferência: ilíquido − IRT − INSS do trabalhador − vales/adiantamentos (sem o remanescente). */
export function netFromParts(v: PayrollValues) {
  return fromCents(toCents(v.grossSalary) - toCents(v.irt) - toCents(v.inssWorker) - toCents(v.advances));
}

export interface PayrollCheck {
  level: "aviso" | "info";
  text: string;
}

/** Conferência de uma linha (não bloqueia a gravação: os valores apurados prevalecem). */
export function checkLine(v: PayrollValues): PayrollCheck[] {
  const out: PayrollCheck[] = [];
  for (const f of PAYROLL_FIELDS) if (v[f.key] < 0) out.push({ level: "aviso", text: `${f.label} negativo.` });
  const g = grossFromParts(v);
  if (toCents(g) !== toCents(v.grossSalary)) out.push({ level: "aviso", text: `Ilíquido (${v.grossSalary.toFixed(2)}) ≠ soma das parcelas (${g.toFixed(2)}).` });
  const n = netFromParts(v);
  const diff = toCents(v.netPay) - toCents(n);
  if (toCents(v.remainder) === 0) {
    if (diff !== 0) out.push({ level: "aviso", text: `Líquido (${v.netPay.toFixed(2)}) ≠ ilíquido − IRT − INSS − adiantamentos (${n.toFixed(2)}).` });
  } else if (diff !== 0) {
    out.push({ level: "info", text: `Com remanescente: diferença de ${fromCents(diff).toFixed(2)} face ao líquido de conferência (regra do remanescente por validar).` });
  }
  if (toCents(v.irtBase) > toCents(v.grossSalary) && toCents(v.grossSalary) > 0) out.push({ level: "aviso", text: "Matéria colectável superior ao ilíquido." });
  return out;
}

/** Totais da folha (exactos) e custo para a entidade empregadora. */
export function sheetTotals(lines: PayrollValues[]) {
  const t = emptyValues();
  for (const f of PAYROLL_FIELDS) t[f.key] = fromCents(lines.reduce((a, l) => a + toCents(l[f.key]), 0));
  return { ...t, employerCost: fromCents(toCents(t.grossSalary) + toCents(t.inssEmployer)), count: lines.length };
}

export const PAYROLL_STATUS_LABEL: Record<string, string> = { rascunho: "Em preparação", validada: "Validada" };
