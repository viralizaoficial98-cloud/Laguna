/**
 * Gestão de Pessoal: equipas, fichas de trabalhadores e folhas salariais por mês e equipa.
 *
 * - Permissões verificadas aqui (servidor), em todas as consultas e exportações:
 *   staff.view/staff.manage (fichas, sem valores salariais) e payroll.view/manage/validate (detalhe salarial).
 * - Os valores das folhas são apurados no Primavera e registados/conferidos no portal (sem fórmulas fiscais).
 * - Pagamento salarial: a folha pode ser vinculada a UMA despesa (payroll_sheets.expenseId é único) ou gerar
 *   o lançamento em Despesas. Se já existir um lançamento de salários do mesmo mês por vincular, a criação é
 *   recusada e o lançamento existente é proposto para reutilização (sem dupla contagem).
 * - Os dados salariais nunca são escritos nos registos técnicos (logs); a auditoria guarda apenas totais.
 */
import type { Expense, Session } from "@/types";
import { can } from "@/config/permissions";
import { prisma, type Tx } from "../db";
import { ActionError } from "../errors";
import { fromRow, toRow } from "../mapping";
import { auditLog, isoDate, mid, requirePerm, toDateOnly, withWrite } from "./common";
import { PAYROLL_FIELDS, checkLine, sheetTotals, type PayrollField, type PayrollLineView, type PayrollValues } from "@/domain/payroll";
import { MONTH_NAMES, monthKey } from "@/domain/expense-maps";
import { isKz, roundKz } from "@/lib/money";

const WORKER_STATUS = ["activo", "inactivo", "suspenso"] as const;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const PAYROLL_FAMILY_ID = "xc_pessoal";
export const PAYROLL_SUBFAMILY_ID = "xc_pessoal_salarios";

type Hist = { at: string; by: string; text: string }[];
const hist = (raw: string | null | undefined): Hist => {
  try {
    return raw ? (JSON.parse(raw) as Hist) : [];
  } catch {
    return [];
  }
};
const clean = (v: unknown, max: number) => (v === undefined || v === null ? undefined : String(v).replace(/\s+/g, " ").trim().slice(0, max));

// ————————————————————————— Equipas e trabalhadores —————————————————————————

export async function listTeams(sess: Session) {
  if (!can(sess.role, "staff.view") && !can(sess.role, "payroll.view")) requirePerm(sess, "staff.view");
  return prisma.staffTeam.findMany({ orderBy: { position: "asc" } });
}

function workerView(w: Awaited<ReturnType<typeof prisma.staffWorker.findFirstOrThrow>> & { team?: { name: string } | null }) {
  return {
    id: w.id,
    name: w.name,
    jobTitle: w.jobTitle,
    email: w.email ?? undefined,
    phone: w.phone ?? undefined,
    teamId: w.teamId,
    teamName: w.team?.name,
    status: w.status,
    startDate: isoDate(w.startDate) ?? undefined,
    endDate: isoDate(w.endDate) ?? undefined,
    notes: w.notes ?? undefined,
    history: hist(w.history),
    createdAt: w.createdAt.toISOString(),
    createdBy: w.createdBy ?? undefined,
  };
}

export async function listWorkers(sess: Session) {
  requirePerm(sess, "staff.view");
  const rows = await prisma.staffWorker.findMany({ include: { team: true }, orderBy: [{ teamId: "asc" }, { name: "asc" }] });
  return rows.map(workerView);
}

export async function getWorker(sess: Session, id: string) {
  requirePerm(sess, "staff.view");
  const w = await prisma.staffWorker.findUnique({ where: { id }, include: { team: true } });
  if (!w) throw new ActionError("Trabalhador inexistente.", 404);
  // folhas em que o trabalhador aparece: só para quem pode ver o detalhe salarial
  const sheets = can(sess.role, "payroll.view")
    ? (await prisma.payrollLine.findMany({ where: { workerId: id }, include: { sheet: { include: { team: true } } }, orderBy: { sheet: { year: "desc" } } })).map((l) => ({
        sheetId: l.sheetId,
        year: l.sheet.year,
        month: l.sheet.month,
        team: l.sheet.team.name,
        status: l.sheet.status,
        netPay: Number(l.netPay),
        grossSalary: Number(l.grossSalary),
      }))
    : undefined;
  return { worker: workerView(w), sheets };
}

export interface WorkerInput {
  name?: string;
  jobTitle?: string;
  email?: string | null;
  phone?: string | null;
  teamId?: string;
  status?: string;
  startDate?: string | null;
  endDate?: string | null;
  notes?: string | null;
}

export async function saveWorker(sess: Session, id: string | null, input: WorkerInput) {
  requirePerm(sess, "staff.manage");
  return withWrite(async (tx) => {
    const cur = id ? await tx.staffWorker.findUnique({ where: { id } }) : null;
    if (id && !cur) throw new ActionError("Trabalhador inexistente.", 404);
    const name = clean(input.name ?? cur?.name, 160);
    const jobTitle = clean(input.jobTitle ?? cur?.jobTitle, 120);
    const teamId = input.teamId ?? cur?.teamId;
    const status = input.status ?? cur?.status ?? "activo";
    if (!name || !jobTitle || !teamId) throw new ActionError("Indique o nome, a função e a equipa.", 400);
    if (!(WORKER_STATUS as readonly string[]).includes(status)) throw new ActionError("Estado inválido.", 400);
    if (!(await tx.staffTeam.findUnique({ where: { id: teamId } }))) throw new ActionError("Equipa inexistente.", 400);
    const email = input.email === undefined ? cur?.email ?? null : clean(input.email, 190) || null;
    if (email && !EMAIL_RE.test(email)) throw new ActionError("Email inválido.", 400);
    const dateOrNull = (v: string | null | undefined, prev: Date | null | undefined) => (v === undefined ? prev ?? null : v ? toDateOnly(v) : null);
    const data = {
      name,
      jobTitle,
      teamId,
      status,
      email,
      phone: input.phone === undefined ? cur?.phone ?? null : clean(input.phone, 40) || null,
      startDate: dateOrNull(input.startDate, cur?.startDate),
      endDate: dateOrNull(input.endDate, cur?.endDate),
      notes: input.notes === undefined ? cur?.notes ?? null : clean(input.notes, 2000) || null,
    };
    const now = new Date().toISOString();
    if (cur) {
      const changed = (Object.keys(data) as (keyof typeof data)[]).filter((k) => String(data[k] ?? "") !== String((cur as Record<string, unknown>)[k] ?? ""));
      const row = await tx.staffWorker.update({ where: { id: cur.id }, data: { ...data, history: JSON.stringify([...hist(cur.history), { at: now, by: sess.name, text: `Ficha actualizada: ${changed.join(", ") || "sem alterações"}.` }]) } });
      await auditLog(tx, sess, "Ficha de trabalhador actualizada", "staff_worker", row.id, changed.join(", "));
      return { id: row.id };
    }
    const row = await tx.staffWorker.create({ data: { id: mid("wrk"), ...data, createdBy: sess.name, history: JSON.stringify([{ at: now, by: sess.name, text: "Ficha criada." }]) } });
    await auditLog(tx, sess, "Trabalhador registado", "staff_worker", row.id, `equipa ${teamId}`);
    return { id: row.id };
  });
}

// ————————————————————————— Folhas salariais —————————————————————————

const lineValues = (l: Record<string, unknown>): PayrollValues => Object.fromEntries(PAYROLL_FIELDS.map((f) => [f.key, Number(l[f.key] ?? 0)])) as PayrollValues;

async function linkedExpense(tx: Tx | typeof prisma, expenseId: string | null) {
  if (!expenseId) return null;
  const e = await tx.expense.findUnique({ where: { id: expenseId } });
  return e ? { id: e.id, status: e.status ?? "paga", netAmount: Number(e.netAmount ?? e.amount), paidAmount: Number(e.paidAmount ?? 0), paymentDate: isoDate(e.paymentDate) ?? undefined, competence: e.competence ?? undefined, description: e.description } : null;
}

export async function listSheets(sess: Session, year?: number) {
  requirePerm(sess, "payroll.view");
  const sheets = await prisma.payrollSheet.findMany({ where: year ? { year } : {}, include: { team: true, lines: true }, orderBy: [{ year: "desc" }, { month: "desc" }, { teamId: "asc" }] });
  return Promise.all(
    sheets.map(async (s) => ({
      id: s.id,
      year: s.year,
      month: s.month,
      teamId: s.teamId,
      teamName: s.team.name,
      status: s.status,
      preparedBy: s.preparedBy ?? undefined,
      validatedBy: s.validatedBy ?? undefined,
      validatedAt: s.validatedAt?.toISOString(),
      totals: sheetTotals(s.lines.map((l) => lineValues(l as unknown as Record<string, unknown>))),
      warnings: s.lines.reduce((a, l) => a + checkLine(lineValues(l as unknown as Record<string, unknown>)).filter((c) => c.level === "aviso").length, 0),
      expense: await linkedExpense(prisma, s.expenseId),
    })),
  );
}

export async function getSheet(sess: Session, id: string) {
  requirePerm(sess, "payroll.view");
  const s = await prisma.payrollSheet.findUnique({ where: { id }, include: { team: true, lines: { orderBy: { position: "asc" } } } });
  if (!s) throw new ActionError("Folha inexistente.", 404);
  const lines: (PayrollLineView & { checks: ReturnType<typeof checkLine> })[] = s.lines.map((l) => {
    const v = lineValues(l as unknown as Record<string, unknown>);
    return { id: l.id, workerId: l.workerId, workerName: l.workerName, jobTitle: l.jobTitle, position: l.position, notes: l.notes ?? undefined, ...v, checks: checkLine(v) };
  });
  return {
    sheet: {
      id: s.id,
      year: s.year,
      month: s.month,
      label: `${MONTH_NAMES[s.month - 1]}/${s.year}`,
      teamId: s.teamId,
      teamName: s.team.name,
      status: s.status,
      notes: s.notes ?? undefined,
      preparedBy: s.preparedBy ?? undefined,
      validatedBy: s.validatedBy ?? undefined,
      validatedAt: s.validatedAt?.toISOString(),
      history: hist(s.history),
      expense: await linkedExpense(prisma, s.expenseId),
    },
    lines,
    totals: sheetTotals(lines),
  };
}

export async function createSheet(sess: Session, input: { year?: number; month?: number; teamId?: string }) {
  requirePerm(sess, "payroll.manage");
  const year = Number(input.year);
  const month = Number(input.month);
  if (!Number.isInteger(year) || year < 2020 || year > 2100 || !Number.isInteger(month) || month < 1 || month > 12) throw new ActionError("Indique o ano e o mês.", 400);
  if (!input.teamId) throw new ActionError("Indique a equipa.", 400);
  return withWrite(async (tx) => {
    const team = await tx.staffTeam.findUnique({ where: { id: input.teamId } });
    if (!team) throw new ActionError("Equipa inexistente.", 400);
    if (await tx.payrollSheet.findUnique({ where: { year_month_teamId: { year, month, teamId: team.id } } })) throw new ActionError(`Já existe a folha de ${MONTH_NAMES[month - 1]}/${year} da equipa ${team.name}.`, 409);
    const workers = await tx.staffWorker.findMany({ where: { teamId: team.id, status: "activo" }, orderBy: { name: "asc" } });
    const id = mid("pay");
    const now = new Date().toISOString();
    await tx.payrollSheet.create({ data: { id, year, month, teamId: team.id, status: "rascunho", preparedBy: sess.name, history: JSON.stringify([{ at: now, by: sess.name, text: `Folha criada com ${workers.length} trabalhador(es) activo(s).` }]) } });
    if (workers.length)
      await tx.payrollLine.createMany({
        data: workers.map((w, i) => ({ id: mid("pyl"), sheetId: id, workerId: w.id, workerName: w.name, jobTitle: w.jobTitle, position: i + 1, ...Object.fromEntries(PAYROLL_FIELDS.map((f) => [f.key, "0"])) })) as never,
      });
    await auditLog(tx, sess, "Folha salarial criada", "payroll_sheet", id, `${monthKey(year, month)} · ${team.name}`);
    return { id };
  });
}

export interface SheetLineInput {
  workerId: string;
  notes?: string;
  values: Partial<Record<PayrollField, number>>;
}

export async function saveSheet(sess: Session, id: string, input: { notes?: string; lines?: SheetLineInput[] }) {
  requirePerm(sess, "payroll.manage");
  if (input.lines && (!Array.isArray(input.lines) || input.lines.length > 300)) throw new ActionError("Linhas inválidas.", 400);
  return withWrite(async (tx) => {
    const s = await tx.payrollSheet.findUnique({ where: { id } });
    if (!s) throw new ActionError("Folha inexistente.", 404);
    if (s.status !== "rascunho") throw new ActionError("Folha validada: reabra-a para alterar.", 409);
    const now = new Date().toISOString();
    let text = "Folha actualizada.";
    if (input.lines) {
      const ids = input.lines.map((l) => l.workerId);
      if (new Set(ids).size !== ids.length) throw new ActionError("Trabalhador repetido na folha.", 400);
      const workers = await tx.staffWorker.findMany({ where: { id: { in: ids } } });
      if (workers.length !== ids.length) throw new ActionError("Trabalhador inexistente na folha.", 400);
      const existing = await tx.payrollLine.findMany({ where: { sheetId: id } });
      const data = input.lines.map((l, i) => {
        const w = workers.find((x) => x.id === l.workerId)!;
        const prev = existing.find((x) => x.workerId === l.workerId);
        const vals: Record<string, string> = {};
        for (const f of PAYROLL_FIELDS) {
          const v = Number(l.values?.[f.key] ?? 0);
          if (!Number.isFinite(v) || v < 0 || v > 1_000_000_000) throw new ActionError(`${f.label} inválido (${w.name}).`, 400);
          if (!isKz(v)) throw new ActionError(`${f.label}: no máximo duas casas decimais.`, 400);
          vals[f.key] = roundKz(v).toFixed(2);
        }
        return { id: prev?.id ?? mid("pyl"), sheetId: id, workerId: w.id, workerName: prev?.workerName ?? w.name, jobTitle: prev?.jobTitle ?? w.jobTitle, position: i + 1, notes: clean(l.notes, 1000) || null, ...vals };
      });
      await tx.payrollLine.deleteMany({ where: { sheetId: id } });
      if (data.length) await tx.payrollLine.createMany({ data: data as never });
      const t = sheetTotals(data.map((d) => lineValues(d)));
      text = `Valores registados: ${data.length} linha(s), líquido total ${t.netPay.toFixed(2)} Kz.`;
    }
    await tx.payrollSheet.update({ where: { id }, data: { notes: input.notes === undefined ? s.notes : clean(input.notes, 2000) || null, preparedBy: sess.name, history: JSON.stringify([...hist(s.history), { at: now, by: sess.name, text }]) } });
    await auditLog(tx, sess, "Folha salarial actualizada", "payroll_sheet", id, text);
    return { id };
  });
}

export async function setSheetStatus(sess: Session, id: string, input: { action?: string; reason?: string }) {
  requirePerm(sess, "payroll.validate");
  return withWrite(async (tx) => {
    const s = await tx.payrollSheet.findUnique({ where: { id }, include: { lines: true } });
    if (!s) throw new ActionError("Folha inexistente.", 404);
    const now = new Date();
    if (input.action === "validate") {
      if (s.status !== "rascunho") throw new ActionError("A folha já está validada.", 409);
      if (!s.lines.length) throw new ActionError("A folha não tem linhas.", 400);
      await tx.payrollSheet.update({ where: { id }, data: { status: "validada", validatedBy: sess.name, validatedAt: now, history: JSON.stringify([...hist(s.history), { at: now.toISOString(), by: sess.name, text: "Folha validada." }]) } });
      await auditLog(tx, sess, "Folha salarial validada", "payroll_sheet", id);
    } else if (input.action === "reopen") {
      const reason = clean(input.reason, 500);
      if (!reason) throw new ActionError("Indique o motivo da reabertura.", 400);
      if (s.status !== "validada") throw new ActionError("A folha não está validada.", 409);
      await tx.payrollSheet.update({ where: { id }, data: { status: "rascunho", validatedBy: null, validatedAt: null, history: JSON.stringify([...hist(s.history), { at: now.toISOString(), by: sess.name, text: `Reaberta: ${reason}` }]) } });
      await auditLog(tx, sess, "Folha salarial reaberta", "payroll_sheet", id, reason);
    } else throw new ActionError("Acção inválida.", 400);
    return { id };
  });
}

export async function deleteSheet(sess: Session, id: string) {
  requirePerm(sess, "payroll.manage");
  return withWrite(async (tx) => {
    const s = await tx.payrollSheet.findUnique({ where: { id } });
    if (!s) throw new ActionError("Folha inexistente.", 404);
    if (s.status !== "rascunho" || s.expenseId) throw new ActionError("Só folhas em preparação e sem pagamento vinculado podem ser eliminadas.", 409);
    await tx.payrollSheet.delete({ where: { id } });
    await auditLog(tx, sess, "Folha salarial eliminada", "payroll_sheet", id, `${monthKey(s.year, s.month)} · ${s.teamId}`);
    return { id };
  });
}

/**
 * Vínculo do pagamento salarial a Despesas (sem dupla contagem):
 *  - link: associa um lançamento existente (não anulado, ainda não vinculado a outra folha);
 *  - create: cria o lançamento "Pessoal → Salários" pelo líquido a pagar, excepto se já existir um
 *    lançamento de salários da mesma competência por vincular (devolve-o para reutilização);
 *  - unlink: remove o vínculo (o lançamento mantém-se em Despesas).
 */
export async function linkSheetExpense(
  sess: Session,
  id: string,
  input: { mode?: string; expenseId?: string; paymentDate?: string; confirmNew?: boolean; reason?: string },
) {
  requirePerm(sess, "payroll.manage");
  requirePerm(sess, "expenses.record");
  return withWrite(async (tx) => {
    const s = await tx.payrollSheet.findUnique({ where: { id }, include: { team: true, lines: true } });
    if (!s) throw new ActionError("Folha inexistente.", 404);
    const competence = monthKey(s.year, s.month);
    const current = s.expenseId ? await tx.expense.findUnique({ where: { id: s.expenseId } }) : null;
    const currentActive = current && current.status !== "anulada";
    const now = new Date().toISOString();
    const addSheetHist = (text: string) => JSON.stringify([...hist(s.history), { at: now, by: sess.name, text }]);
    const addExpHist = (raw: string | null, text: string) => JSON.stringify([...hist(raw), { at: now, by: sess.name, text }]);

    if (input.mode === "unlink") {
      if (!current) throw new ActionError("A folha não tem pagamento vinculado.", 409);
      const reason = clean(input.reason, 500);
      if (!reason) throw new ActionError("Indique o motivo.", 400);
      await tx.payrollSheet.update({ where: { id }, data: { expenseId: null, history: addSheetHist(`Vínculo ao lançamento ${current.id} removido: ${reason}`) } });
      await tx.expense.update({ where: { id: current.id }, data: { payrollSheetId: null, history: addExpHist(current.history, `Desvinculada da folha salarial ${competence} (${s.team.name}): ${reason}`) } });
      await auditLog(tx, sess, "Pagamento salarial desvinculado", "payroll_sheet", id, `${current.id} · ${reason}`);
      return { id, expenseId: null };
    }
    if (currentActive) throw new ActionError("A folha já tem um pagamento vinculado em Despesas — reutilize esse lançamento.", 409);

    if (input.mode === "link") {
      const e = input.expenseId ? await tx.expense.findUnique({ where: { id: input.expenseId } }) : null;
      if (!e || e.status === "anulada") throw new ActionError("Lançamento de despesa inexistente ou anulado.", 400);
      if (e.payrollSheetId && e.payrollSheetId !== id) throw new ActionError("Este lançamento já está vinculado a outra folha salarial.", 409);
      await tx.payrollSheet.update({ where: { id }, data: { expenseId: e.id, history: addSheetHist(`Pagamento vinculado ao lançamento ${e.id} (${e.description}).`) } });
      await tx.expense.update({ where: { id: e.id }, data: { payrollSheetId: id, history: addExpHist(e.history, `Vinculada à folha salarial ${competence} (${s.team.name}).`) } });
      await auditLog(tx, sess, "Pagamento salarial vinculado", "payroll_sheet", id, e.id);
      return { id, expenseId: e.id };
    }

    if (input.mode === "create") {
      if (!s.lines.length) throw new ActionError("A folha não tem linhas.", 400);
      const totals = sheetTotals(s.lines.map((l) => lineValues(l as unknown as Record<string, unknown>)));
      if (!(totals.netPay > 0)) throw new ActionError("O líquido a pagar da folha é zero.", 400);
      const candidates = await tx.expense.findMany({ where: { subfamilyId: PAYROLL_SUBFAMILY_ID, competence, payrollSheetId: null, NOT: { status: "anulada" } } });
      if (candidates.length && !input.confirmNew)
        throw new ActionError(`Já existe ${candidates.length} lançamento(s) de salários de ${competence} por vincular. Vincule o existente para evitar a dupla contagem (ou confirme que se trata de outro pagamento).`, 409, {
          candidates: candidates.map((c) => ({ id: c.id, description: c.description, netAmount: Number(c.netAmount ?? c.amount) })),
        });
      if (input.paymentDate && !/^\d{4}-\d{2}-\d{2}$/.test(input.paymentDate)) throw new ActionError("Data do pagamento inválida.", 400);
      const paid = !!input.paymentDate;
      const date = input.paymentDate ?? `${competence}-${String(new Date(Date.UTC(s.year, s.month, 0)).getUTCDate()).padStart(2, "0")}`;
      const eid = mid("exp");
      const expense: Expense = {
        id: eid,
        date,
        competence,
        period: `${s.year}-T${Math.floor((s.month - 1) / 3) + 1}`,
        category: "Administração",
        familyId: PAYROLL_FAMILY_ID,
        subfamilyId: PAYROLL_SUBFAMILY_ID,
        description: `Salários ${MONTH_NAMES[s.month - 1]}/${s.year} — equipa ${s.team.name}`,
        supplierKind: "ocasional",
        supplierName: `Trabalhadores — equipa ${s.team.name}`,
        amount: totals.netPay,
        vat: 0,
        withholding: 0,
        netAmount: totals.netPay,
        status: paid ? "paga" : "aprovada",
        paidAmount: paid ? totals.netPay : 0,
        paymentDate: input.paymentDate,
        payments: paid ? [{ id: mid("xpp"), date: input.paymentDate!, amount: totals.netPay, by: sess.name, at: now }] : [],
        payrollSheetId: id,
        createdBy: sess.name,
        history: [{ at: now, by: sess.name, text: `Gerada a partir da folha salarial ${competence} (${s.team.name}).` }],
      };
      await tx.expense.create({ data: toRow("expenses", expense as unknown as Record<string, unknown>) as never });
      await tx.payrollSheet.update({ where: { id }, data: { expenseId: eid, history: addSheetHist(`Lançamento de despesa ${eid} criado (${totals.netPay.toFixed(2)} Kz).`) } });
      await auditLog(tx, sess, "Despesa de salários gerada da folha", "expense", eid, `${competence} · ${s.team.name} · ${totals.netPay.toFixed(2)} Kz`);
      return { id, expenseId: eid };
    }
    throw new ActionError("Modo inválido.", 400);
  });
}

/** CSV da folha (detalhe salarial — apenas payroll.view). */
export async function sheetCsv(sess: Session, id: string) {
  const { sheet, lines, totals } = await getSheet(sess, id);
  const head = ["Nome", "Função", ...PAYROLL_FIELDS.map((f) => f.label), "Observações"];
  const num = (v: number) => v.toFixed(2).replace(".", ",");
  const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const rows = [
    ...lines.map((l) => [cell(l.workerName), cell(l.jobTitle), ...PAYROLL_FIELDS.map((f) => num(l[f.key])), cell(l.notes ?? "")]),
    ["TOTAL", "", ...PAYROLL_FIELDS.map((f) => num(totals[f.key])), ""],
  ];
  return { name: `folha-${sheet.year}-${String(sheet.month).padStart(2, "0")}-${sheet.teamName.toLowerCase().replace(/[^a-z0-9]+/g, "-")}.csv`, csv: "﻿" + [head.map(cell), ...rows].map((r) => r.join(";")).join("\r\n") };
}

/** Lançamentos de despesa que podem ser vinculados a folhas (salários, não anulados, sem folha). */
export async function linkableExpenses(sess: Session) {
  requirePerm(sess, "payroll.manage");
  const rows = await prisma.expense.findMany({ where: { payrollSheetId: null, NOT: { status: "anulada" }, OR: [{ familyId: PAYROLL_FAMILY_ID }, { familyId: null }] }, orderBy: { date: "desc" }, take: 200 });
  return rows.map((r) => fromRow("expenses", r as unknown as Record<string, unknown>) as unknown as Expense).map((e) => ({ id: e.id, description: e.description, date: e.date, competence: e.competence, netAmount: e.netAmount ?? e.amount, supplierName: e.supplierName, subfamilyId: e.subfamilyId }));
}
