/**
 * Mapas de despesas no servidor (consultas e exportações com verificação de permissões).
 * Usa o mesmo cálculo das páginas (src/domain/expense-maps.ts).
 */
import type { Expense, ExpenseClass, Session } from "@/types";
import { prisma } from "../db";
import { ActionError } from "../errors";
import { fromRow } from "../mapping";
import { requirePerm } from "./common";
import { MAP_HEAD, monthKey, monthlyMap, quarterMap, toCsv, mapExportRows, type MapBasis } from "@/domain/expense-maps";

async function load() {
  const [e, c] = await Promise.all([prisma.expense.findMany(), prisma.expenseClass.findMany()]);
  return {
    expenses: e.map((r) => fromRow("expenses", r as unknown as Record<string, unknown>) as unknown as Expense),
    classes: c.map((r) => fromRow("expenseClasses", r as unknown as Record<string, unknown>) as unknown as ExpenseClass),
  };
}

function params(sp: URLSearchParams) {
  const year = Number(sp.get("year"));
  if (!Number.isInteger(year) || year < 2000 || year > 2100) throw new ActionError("Indique o ano.", 400);
  const basis = (sp.get("basis") ?? "competencia") as MapBasis;
  if (basis !== "competencia" && basis !== "pagamento") throw new ActionError("Visão inválida.", 400);
  return { year, basis };
}

export async function monthlyMapFor(sess: Session, sp: URLSearchParams) {
  requirePerm(sess, "expenses.view");
  const { year, basis } = params(sp);
  const month = Number(sp.get("month"));
  if (!Number.isInteger(month) || month < 1 || month > 12) throw new ActionError("Indique o mês.", 400);
  const { expenses, classes } = await load();
  const m = monthlyMap(expenses, classes, monthKey(year, month), basis);
  return { map: m, csv: () => toCsv(MAP_HEAD, mapExportRows(m)), name: `mapa-despesas-${m.month}-${basis}.csv` };
}

export async function quarterMapFor(sess: Session, sp: URLSearchParams) {
  requirePerm(sess, "expenses.view");
  const { year, basis } = params(sp);
  const quarter = Number(sp.get("quarter"));
  if (![1, 2, 3, 4].includes(quarter)) throw new ActionError("Indique o trimestre.", 400);
  const { expenses, classes } = await load();
  const q = quarterMap(expenses, classes, year, quarter, basis);
  const csv = () =>
    toCsv(
      ["Família", ...q.months.map((m) => `${m.month} (Kz)`), "Trimestre (Kz)"],
      [...q.families.map((f) => [f.name, ...f.byMonth.map((b) => b.net), f.total.net]), ["TOTAL", ...q.byMonth.map((b) => b.net), q.total.net]],
    );
  return { map: q, csv, name: `consolidado-despesas-${year}-T${quarter}-${basis}.csv` };
}
