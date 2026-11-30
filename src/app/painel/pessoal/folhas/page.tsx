"use client";

import { AlertTriangle, ArrowLeft, CheckCircle2, FileText, Link2, Plus, Printer, RotateCcw, Save, Trash2 } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApi } from "@/hooks/use-api";
import { useSession } from "@/hooks/use-session";
import { useDemoStore } from "@/store/demo-store";
import { can } from "@/config/permissions";
import { apiJson } from "@/lib/api-client";
import { formatKz2, formatNum2 } from "@/lib/money";
import { formatDateTime, todayISO } from "@/lib/utils";
import { MONTH_NAMES } from "@/domain/expense-maps";
import { PAYROLL_FIELDS, PAYROLL_STATUS_LABEL, checkLine, emptyValues, sheetTotals, type PayrollField, type PayrollValues } from "@/domain/payroll";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { LandscapePrint, PrintHeader, SignatureBlock } from "@/components/app/print-blocks";
import type { SheetDetail, SheetSummary, Team, Worker } from "../types";

/** Gestão de Pessoal — folhas salariais por mês e equipa (valores apurados no Primavera, conferidos aqui). */
export default function FolhasPage() {
  const [sheetId, setSheetId] = useState<string | null>(null);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setSheetId(new URLSearchParams(window.location.search).get("id"));
  }, []);
  const open = (id: string | null) => {
    setSheetId(id);
    window.history.replaceState(null, "", id ? `?id=${id}` : window.location.pathname);
  };
  return sheetId ? <SheetEditor id={sheetId} onBack={() => open(null)} /> : <SheetList onOpen={open} />;
}

function SheetList({ onOpen }: { onOpen: (id: string) => void }) {
  const session = useSession();
  const manage = can(session?.role, "payroll.manage");
  const [year, setYear] = useState(Number(todayISO().slice(0, 4)));
  const { data, error, reload } = useApi<{ sheets: SheetSummary[] }>(`/api/payroll?year=${year}`);
  const { data: teams } = useApi<{ teams: Team[] }>("/api/staff/teams");
  const [creating, setCreating] = useState(false);
  const byMonth = useMemo(() => {
    const m = new Map<number, SheetSummary[]>();
    (data?.sheets ?? []).forEach((s) => m.set(s.month, [...(m.get(s.month) ?? []), s]));
    return [...m.entries()].sort((a, b) => b[0] - a[0]);
  }, [data]);
  return (
    <>
      <PageHeader
        eyebrow="Gestão de Pessoal"
        title="Folhas salariais"
        description="Uma folha por mês e equipa, com linhas individuais e totais. Nesta fase os valores (incluindo IRT e INSS) são apurados no Primavera e registados aqui para conferência — o portal não calcula impostos."
        actions={
          manage && (
            <Button onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> Nova folha
            </Button>
          )
        }
      />
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className="mb-4 flex items-end gap-2">
        <Field label="Ano" className="w-28">
          <Select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano">
            {[0, 1, 2].map((d) => (
              <option key={d}>{Number(todayISO().slice(0, 4)) - d}</option>
            ))}
          </Select>
        </Field>
      </div>
      <div className="space-y-4">
        {byMonth.map(([month, sheets]) => {
          const totals = sheetTotals(sheets.map((s) => s.totals));
          return (
            <Card key={month}>
              <CardHeader title={`${MONTH_NAMES[month - 1]} ${year}`} description={`${sheets.length} folha(s) · líquido ${formatKz2(totals.netPay)} · custo da entidade ${formatKz2(sheets.reduce((a, s) => a + Math.round(s.totals.employerCost * 100), 0) / 100)}`} />
              <ul className="divide-y divide-graphite-100">
                {sheets.map((s) => (
                  <li key={s.id}>
                    <button type="button" onClick={() => onOpen(s.id)} className="flex w-full flex-wrap items-center justify-between gap-3 px-5 py-3 text-left hover:bg-graphite-50">
                      <span>
                        <span className="font-medium text-navy-900">Equipa {s.teamName}</span>
                        <span className="block text-xs text-graphite-500">
                          {s.totals.count} trabalhador(es) · {s.preparedBy ? `preparada por ${s.preparedBy}` : ""}
                          {s.validatedBy ? ` · validada por ${s.validatedBy}` : ""}
                        </span>
                      </span>
                      <span className="flex flex-wrap items-center gap-2 text-sm">
                        <Badge tone={s.status === "validada" ? "success" : "neutral"}>{PAYROLL_STATUS_LABEL[s.status]}</Badge>
                        {s.warnings > 0 && <Badge tone="warning">{s.warnings} aviso(s)</Badge>}
                        {s.expense && s.expense.status !== "anulada" ? (
                          <Badge tone="info">
                            <Link2 className="h-3 w-3" /> pagamento vinculado
                          </Badge>
                        ) : (
                          <Badge tone="gold">sem pagamento</Badge>
                        )}
                        <strong className="tabular-nums">{formatKz2(s.totals.netPay)}</strong>
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            </Card>
          );
        })}
        {data && !byMonth.length && <p className="rounded-2xl border border-dashed border-graphite-200 p-6 text-center text-sm text-graphite-500">Sem folhas em {year}.</p>}
      </div>
      {creating && (
        <NewSheet
          teams={teams?.teams ?? []}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            reload();
            onOpen(id);
          }}
        />
      )}
    </>
  );
}

function NewSheet({ teams, onClose, onCreated }: { teams: Team[]; onClose: () => void; onCreated: (id: string) => void }) {
  const t = todayISO();
  const [f, setF] = useState({ year: Number(t.slice(0, 4)), month: Number(t.slice(5, 7)), teamId: teams[0]?.id ?? "" });
  return (
    <Modal
      open
      onClose={onClose}
      title="Nova folha salarial"
      description="A folha é criada com os trabalhadores activos da equipa (valores a zero, para registar os apurados no Primavera)."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={async () => {
              try {
                const r = await apiJson<{ id: string }>("/api/payroll", { method: "POST", json: { ...f, teamId: f.teamId || teams[0]?.id } });
                toast.success("Folha criada");
                onCreated(r.id);
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Erro");
              }
            }}
          >
            Criar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3">
        <Field label="Ano">
          <Input type="number" value={f.year} onChange={(e) => setF({ ...f, year: Number(e.target.value) })} />
        </Field>
        <Field label="Mês">
          <Select value={f.month} onChange={(e) => setF({ ...f, month: Number(e.target.value) })} aria-label="Mês da folha">
            {MONTH_NAMES.map((n, i) => (
              <option key={n} value={i + 1}>
                {n}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Equipa">
          <Select value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })} aria-label="Equipa da folha">
            {teams.map((tm) => (
              <option key={tm.id} value={tm.id}>
                {tm.name}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Modal>
  );
}

type EditLine = { workerId: string; workerName: string; jobTitle: string; notes: string; values: Record<PayrollField, string> };
const toEdit = (l: SheetDetail["lines"][number]): EditLine => ({
  workerId: l.workerId,
  workerName: l.workerName,
  jobTitle: l.jobTitle,
  notes: l.notes ?? "",
  values: Object.fromEntries(PAYROLL_FIELDS.map((f) => [f.key, l[f.key] ? String(l[f.key]) : ""])) as Record<PayrollField, string>,
});
const numeric = (l: EditLine): PayrollValues => Object.fromEntries(PAYROLL_FIELDS.map((f) => [f.key, Number(l.values[f.key]) || 0])) as PayrollValues;

function SheetEditor({ id, onBack }: { id: string; onBack: () => void }) {
  const session = useSession();
  const manage = can(session?.role, "payroll.manage");
  const validate = can(session?.role, "payroll.validate");
  const refresh = useDemoStore((s) => s.refresh);
  const { data, error, reload } = useApi<SheetDetail>(`/api/payroll/${id}`);
  const { data: workers } = useApi<{ workers: Worker[] }>(can(session?.role, "staff.view") ? "/api/staff/workers" : null);
  const [lines, setLines] = useState<EditLine[] | null>(null);
  const [notes, setNotes] = useState("");
  const [dirty, setDirty] = useState(false);
  const [reopening, setReopening] = useState(false);
  const [paying, setPaying] = useState(false);
  const [deleting, setDeleting] = useState(false);
  useEffect(() => {
    if (data && !dirty) {
      /* eslint-disable react-hooks/set-state-in-effect */
      setLines(data.lines.map(toEdit));
      setNotes(data.sheet.notes ?? "");
      /* eslint-enable react-hooks/set-state-in-effect */
    }
  }, [data, dirty]);
  if (error) return <p className="rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>;
  if (!data || !lines) return <p className="text-sm text-graphite-500">A carregar…</p>;
  const { sheet } = data;
  const editable = manage && sheet.status === "rascunho";
  const values = lines.map(numeric);
  const totals = sheetTotals(values);
  const missing = (workers?.workers ?? []).filter((w) => w.status === "activo" && !lines.some((l) => l.workerId === w.id));
  const setVal = (i: number, k: PayrollField, v: string) => {
    setDirty(true);
    setLines(lines.map((l, j) => (j === i ? { ...l, values: { ...l.values, [k]: v } } : l)));
  };
  const save = async () => {
    try {
      await apiJson(`/api/payroll/${id}`, { method: "PATCH", json: { notes, lines: lines.map((l, i) => ({ workerId: l.workerId, notes: l.notes, values: values[i] })) } });
      toast.success("Folha guardada");
      setDirty(false);
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  const setStatus = async (action: "validate" | "reopen", reason?: string) => {
    try {
      if (dirty) throw new Error("Guarde as alterações antes de validar.");
      await apiJson(`/api/payroll/${id}/status`, { method: "POST", json: { action, reason } });
      toast.success(action === "validate" ? "Folha validada" : "Folha reaberta");
      reload();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  const title = `Folha de salário — ${sheet.label}`;
  return (
    <div className="print-root">
      <LandscapePrint />
      <div className="no-print">
        <button type="button" onClick={onBack} className="mb-3 inline-flex items-center gap-1 text-sm text-navy-700 hover:underline">
          <ArrowLeft className="h-4 w-4" /> Folhas salariais
        </button>
        <PageHeader
          eyebrow={`Gestão de Pessoal · equipa ${sheet.teamName}`}
          title={title}
          description={`${PAYROLL_STATUS_LABEL[sheet.status]}${sheet.preparedBy ? ` · preparada por ${sheet.preparedBy}` : ""}${sheet.validatedBy ? ` · validada por ${sheet.validatedBy} em ${formatDateTime(sheet.validatedAt!)}` : ""}`}
          actions={
            <div className="flex flex-wrap gap-2">
              {editable && (
                <Button onClick={() => void save()} disabled={!dirty}>
                  <Save className="h-4 w-4" /> Guardar
                </Button>
              )}
              {validate && sheet.status === "rascunho" && (
                <Button variant="outline" onClick={() => void setStatus("validate")}>
                  <CheckCircle2 className="h-4 w-4" /> Validar
                </Button>
              )}
              {validate && sheet.status === "validada" && (
                <Button variant="outline" onClick={() => setReopening(true)}>
                  <RotateCcw className="h-4 w-4" /> Reabrir
                </Button>
              )}
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Imprimir
              </Button>
              <a className={buttonClass("outline")} href={`/api/payroll/${id}/export`}>
                <FileText className="h-4 w-4" /> CSV
              </a>
              {manage && sheet.status === "rascunho" && !sheet.expense && (
                <Button variant="ghost" onClick={() => setDeleting(true)}>
                  <Trash2 className="h-4 w-4" />
                </Button>
              )}
            </div>
          }
        />
      </div>
      <Card className="print-area">
        <PrintHeader title={title} subtitle={`Equipa ${sheet.teamName}`} />
        <div className="scrollbar-thin overflow-x-auto">
          <table className="print-table w-full min-w-[1500px] text-xs" data-testid="payroll-table">
            <thead>
              <tr className="border-b border-graphite-100 bg-graphite-50/70 text-[10px] tracking-wider text-graphite-500 uppercase print:text-black">
                <th className="sticky left-0 bg-graphite-50 px-2 py-2 text-left print:static">Nome / função</th>
                {PAYROLL_FIELDS.map((f) => (
                  <th key={f.key} className="px-1 py-2 text-right" title={f.label}>
                    {f.short}
                  </th>
                ))}
                <th className="px-2 py-2 text-left">Assinatura</th>
                {editable && <th className="no-print" />}
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-100">
              {lines.map((l, i) => {
                const checks = checkLine(values[i]);
                return (
                  <Fragment key={l.workerId}>
                    <tr>
                      <td className="sticky left-0 bg-white px-2 py-1.5 print:static">
                        <span className="font-medium text-navy-900 print:text-black">{l.workerName}</span>
                        <span className="block text-[10px] text-graphite-500 print:text-black">{l.jobTitle}</span>
                      </td>
                      {PAYROLL_FIELDS.map((f) => (
                        <td key={f.key} className="px-1 py-1 text-right">
                          {editable ? (
                            <input
                              aria-label={`${f.label} — ${l.workerName}`}
                              type="number"
                              min={0}
                              step="0.01"
                              value={l.values[f.key]}
                              placeholder="0"
                              onChange={(e) => setVal(i, f.key, e.target.value)}
                              className={`no-print h-8 w-24 rounded-md border px-1.5 text-right tabular-nums ${f.key === "netPay" || f.key === "grossSalary" ? "border-navy-200 bg-navy-50/40 font-semibold" : "border-graphite-200"}`}
                            />
                          ) : null}
                          <span className={editable ? "hidden print:inline" : "tabular-nums"}>{formatNum2(values[i][f.key])}</span>
                        </td>
                      ))}
                      <td className="min-w-[120px] px-2 py-1.5" />
                      {editable && (
                        <td className="no-print px-1">
                          <button
                            type="button"
                            aria-label={`Retirar ${l.workerName}`}
                            className="text-graphite-400 hover:text-red-600"
                            onClick={() => {
                              setDirty(true);
                              setLines(lines.filter((_, j) => j !== i));
                            }}
                          >
                            <Trash2 className="h-4 w-4" />
                          </button>
                        </td>
                      )}
                    </tr>
                    {checks.length > 0 && (
                      <tr className="no-print">
                        <td colSpan={PAYROLL_FIELDS.length + 3} className="px-2 pb-2 text-[11px]">
                          {checks.map((c, k) => (
                            <span key={k} className={`mr-3 inline-flex items-center gap-1 ${c.level === "aviso" ? "text-amber-700" : "text-graphite-500"}`}>
                              <AlertTriangle className="h-3 w-3" /> {c.text}
                            </span>
                          ))}
                        </td>
                      </tr>
                    )}
                  </Fragment>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-graphite-200 font-semibold">
                <td className="sticky left-0 bg-white px-2 py-2 print:static">TOTAL ({totals.count})</td>
                {PAYROLL_FIELDS.map((f) => (
                  <td key={f.key} className="px-1 py-2 text-right tabular-nums" data-testid={`total-${f.key}`}>
                    {formatNum2(totals[f.key])}
                  </td>
                ))}
                <td />
                {editable && <td className="no-print" />}
              </tr>
            </tfoot>
          </table>
        </div>
        <CardBody>
          {editable && missing.length > 0 && (
            <div className="no-print mb-4 flex flex-wrap items-end gap-2">
              <Field label="Acrescentar trabalhador activo" className="w-72">
                <Select
                  value=""
                  aria-label="Acrescentar trabalhador"
                  onChange={(e) => {
                    const w = missing.find((x) => x.id === e.target.value);
                    if (!w) return;
                    setDirty(true);
                    setLines([...lines, { workerId: w.id, workerName: w.name, jobTitle: w.jobTitle, notes: "", values: Object.fromEntries(Object.keys(emptyValues()).map((k) => [k, ""])) as Record<PayrollField, string> }]);
                  }}
                >
                  <option value="">— seleccione —</option>
                  {missing.map((w) => (
                    <option key={w.id} value={w.id}>
                      {w.name} ({w.teamName})
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
          )}
          <div className="grid gap-4 lg:grid-cols-2">
            <table className="w-full max-w-md text-sm">
              <tbody className="divide-y divide-graphite-100">
                {(
                  [
                    ["Salário ilíquido", totals.grossSalary],
                    ["Desconto INSS do trabalhador", totals.inssWorker],
                    ["INSS da entidade empregadora", totals.inssEmployer],
                    ["Desconto de IRT", totals.irt],
                    ["Vales / adiantamentos", totals.advances],
                    ["Líquido a pagar", totals.netPay],
                    ["Custo da entidade (ilíquido + INSS entidade)", totals.employerCost],
                  ] as [string, number][]
                ).map(([k, v]) => (
                  <tr key={k}>
                    <td className="py-1 pr-3 text-graphite-600 print:text-black">{k}</td>
                    <td className="py-1 text-right font-medium tabular-nums">{formatKz2(v)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="no-print space-y-3">
              <PaymentPanel sheet={sheet} totalNet={totals.netPay} dirty={dirty} onChanged={() => { reload(); void refresh(true); }} openCreate={() => setPaying(true)} />
              {editable ? (
                <Field label="Observações da folha">
                  <Textarea
                    rows={2}
                    value={notes}
                    onChange={(e) => {
                      setDirty(true);
                      setNotes(e.target.value);
                    }}
                  />
                </Field>
              ) : (
                sheet.notes && <p className="rounded-xl bg-graphite-50 p-3 text-sm">{sheet.notes}</p>
              )}
            </div>
          </div>
          <SignatureBlock preparedBy={sheet.preparedBy} labels={["Elaborado por", "Validação", "Visto"]} />
          <details className="no-print mt-6 text-xs text-graphite-600">
            <summary className="cursor-pointer">Histórico da folha</summary>
            <ol className="mt-2 space-y-1">
              {sheet.history.map((h, i) => (
                <li key={i}>
                  {formatDateTime(h.at)} · <strong>{h.by}</strong> — {h.text}
                </li>
              ))}
            </ol>
          </details>
        </CardBody>
      </Card>
      <ReopenModal open={reopening} onClose={() => setReopening(false)} onConfirm={(r) => void setStatus("reopen", r).then(() => setReopening(false))} />
      {paying && (
        <CreateExpenseModal
          sheetId={id}
          label={`${sheet.label} · ${sheet.teamName}`}
          total={totals.netPay}
          onClose={() => setPaying(false)}
          onDone={() => {
            setPaying(false);
            reload();
            void refresh(true);
          }}
        />
      )}
      <ConfirmDialog
        open={deleting}
        onClose={() => setDeleting(false)}
        title="Eliminar folha?"
        description="Só folhas em preparação e sem pagamento vinculado podem ser eliminadas. Fica registado na auditoria."
        confirmLabel="Eliminar"
        onConfirm={async () => {
          try {
            await apiJson(`/api/payroll/${id}`, { method: "DELETE" });
            toast.success("Folha eliminada");
            onBack();
          } catch (e) {
            toast.error(e instanceof Error ? e.message : "Erro");
          }
          setDeleting(false);
        }}
      />
    </div>
  );
}

function PaymentPanel({ sheet, totalNet, dirty, onChanged, openCreate }: { sheet: SheetDetail["sheet"]; totalNet: number; dirty: boolean; onChanged: () => void; openCreate: () => void }) {
  const session = useSession();
  const canLink = can(session?.role, "payroll.manage") && can(session?.role, "expenses.record");
  const { data } = useApi<{ expenses: { id: string; description: string; date: string; competence?: string; netAmount: number; supplierName?: string }[] }>(canLink && !sheet.expense ? "/api/payroll/linkable-expenses" : null);
  const [choice, setChoice] = useState("");
  const call = async (json: Record<string, unknown>, ok: string) => {
    try {
      await apiJson(`/api/payroll/${sheet.id}/expense`, { method: "POST", json });
      toast.success(ok);
      onChanged();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  const e = sheet.expense && sheet.expense.status !== "anulada" ? sheet.expense : null;
  return (
    <div className="rounded-2xl border border-graphite-100 p-4 text-sm">
      <p className="mb-2 text-xs font-semibold tracking-wider text-graphite-500 uppercase">Pagamento em Despesas</p>
      {e ? (
        <div className="space-y-2">
          <p>
            <Link className="font-medium text-navy-700 underline" href={`/painel/despesas?q=${encodeURIComponent(e.description)}`}>
              {e.description}
            </Link>{" "}
            — {formatKz2(e.netAmount)} · {e.status === "paga" ? `pago${e.paymentDate ? ` em ${e.paymentDate}` : ""}` : "por pagar"}
          </p>
          {Math.round(e.netAmount * 100) !== Math.round(totalNet * 100) && <p className="text-amber-700">O valor do lançamento difere do líquido total da folha ({formatKz2(totalNet)}).</p>}
          {canLink && (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => {
                const reason = window.prompt("Motivo para remover o vínculo:");
                if (reason) void call({ mode: "unlink", reason }, "Vínculo removido");
              }}
            >
              Remover vínculo
            </Button>
          )}
        </div>
      ) : canLink ? (
        <div className="space-y-2">
          <p className="text-graphite-600">Sem pagamento vinculado. Vincule o lançamento já registado em Despesas ou gere-o a partir da folha — nunca os dois.</p>
          <div className="flex flex-wrap items-end gap-2">
            <Select value={choice} onChange={(ev) => setChoice(ev.target.value)} aria-label="Lançamento a vincular" className="w-72">
              <option value="">— lançamento existente —</option>
              {(data?.expenses ?? []).map((x) => (
                <option key={x.id} value={x.id}>
                  {x.description} · {formatKz2(x.netAmount)} · {x.competence ?? x.date.slice(0, 7)}
                </option>
              ))}
            </Select>
            <Button size="sm" variant="outline" disabled={!choice} onClick={() => void call({ mode: "link", expenseId: choice }, "Pagamento vinculado")}>
              <Link2 className="h-3.5 w-3.5" /> Vincular
            </Button>
            <Button size="sm" disabled={dirty || !(totalNet > 0)} onClick={openCreate}>
              Gerar lançamento
            </Button>
          </div>
        </div>
      ) : (
        <p className="text-graphite-500">Sem pagamento vinculado.</p>
      )}
    </div>
  );
}

function CreateExpenseModal({ sheetId, label, total, onClose, onDone }: { sheetId: string; label: string; total: number; onClose: () => void; onDone: () => void }) {
  const [paymentDate, setPaymentDate] = useState("");
  const [candidates, setCandidates] = useState<{ id: string; description: string; netAmount: number }[]>([]);
  const submit = async (json: Record<string, unknown>) => {
    const res = await fetch(`/api/payroll/${sheetId}/expense`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(json) });
    const body = (await res.json().catch(() => ({}))) as { error?: string; candidates?: typeof candidates };
    if (res.ok) {
      toast.success(json.mode === "link" ? "Lançamento existente reutilizado" : "Lançamento de salários criado em Despesas");
      onDone();
    } else {
      if (body.candidates) setCandidates(body.candidates);
      toast.error(body.error ?? "Erro");
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      title="Gerar lançamento de salários"
      description={`${label} — líquido total ${formatKz2(total)}. Família Pessoal → Salários, competência do mês da folha.`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void submit({ mode: "create", paymentDate: paymentDate || undefined })}>Criar lançamento</Button>
        </>
      }
    >
      <Field label="Data do pagamento" hint="Vazio = por pagar (aprovada)">
        <Input type="date" max={todayISO()} value={paymentDate} onChange={(e) => setPaymentDate(e.target.value)} />
      </Field>
      {candidates.length > 0 && (
        <div className="mt-4 space-y-2 rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          <p>Já existe(m) lançamento(s) de salários deste mês por vincular. Reutilize-o para não duplicar a despesa:</p>
          {candidates.map((c) => (
            <div key={c.id} className="flex items-center justify-between gap-2">
              <span>
                {c.description} · {formatKz2(c.netAmount)}
              </span>
              <Button size="sm" onClick={() => void submit({ mode: "link", expenseId: c.id })}>
                Vincular este
              </Button>
            </div>
          ))}
          <Button size="sm" variant="ghost" onClick={() => void submit({ mode: "create", paymentDate: paymentDate || undefined, confirmNew: true })}>
            É outro pagamento — criar mesmo assim
          </Button>
        </div>
      )}
    </Modal>
  );
}

function ReopenModal({ open, onClose, onConfirm }: { open: boolean; onClose: () => void; onConfirm: (reason: string) => void }) {
  const [reason, setReason] = useState("");
  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Reabrir folha validada"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button disabled={!reason.trim()} onClick={() => onConfirm(reason)}>
            Reabrir
          </Button>
        </>
      }
    >
      <Field label="Motivo" required>
        <Textarea rows={2} value={reason} onChange={(e) => setReason(e.target.value)} />
      </Field>
    </Modal>
  );
}
