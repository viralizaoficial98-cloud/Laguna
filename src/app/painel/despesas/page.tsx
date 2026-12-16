"use client";

import { AlertTriangle, Ban, CheckCircle2, FileDown, FileSpreadsheet, HandCoins, History, Link2, Pencil, Plus, Receipt, Table2, Tags, Trash2, Wallet, Wrench } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import type { Expense, ExpenseCategory, ExpenseClass, PaymentMethod, PaymentProof } from "@/types";
import { useDemoStore } from "@/store/demo-store";
import { useSession } from "@/hooks/use-session";
import { useApi } from "@/hooks/use-api";
import { can } from "@/config/permissions";
import { EXPENSE_CATEGORIES } from "@/data/operations";
import { fileSrc } from "@/lib/api-client";
import { downloadXlsx } from "@/lib/excel-export";
import { formatDate, formatDateTime, formatKz, formatQuarter, includesText, todayISO, currentYear } from "@/lib/utils";
import { formatKz2, netDifference, netOf, subKz, sumKz } from "@/lib/money";
import { competenceOf, monthLabel, supplierKindOf } from "@/domain/expense-maps";
import { Badge } from "@/components/ui/badge";
import { buttonClass } from "@/components/ui/button";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { StatCard } from "@/components/ui/stat-card";
import { StatusBadge } from "@/components/ui/status-badge";
import { IconBtn } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/search-input";
import { Toolbar } from "@/components/ui/toolbar";
import { Tabs } from "@/components/ui/tabs";
import { Donut, GroupedBars, HBars } from "@/components/charts/charts";
import { ProofInput } from "@/components/app/widgets/proof-input";
import { METHOD_LABELS } from "@/components/app/widgets/review-payment-modal";

type Status = NonNullable<Expense["status"]> | "legado";
const statusOf = (e: Expense): Status => e.status ?? "legado";
const total = (e: Expense) => e.netAmount ?? e.amount;
type Pending = "" | "classificar" | "competencia" | "liquido";
interface BudgetLineOpt {
  id: string;
  name: string;
  kind: string;
  isGroup: boolean;
}

/** Despesas do condomínio: fornecedores, facturas, IVA, retenção, rubricas, estados, pagamentos e relatórios. */
export default function DespesasPage() {
  const session = useSession();
  const expenses = useDemoStore((s) => s.expenses);
  const suppliers = useDemoStore((s) => s.suppliers);
  const classes = useDemoStore((s) => s.expenseClasses);
  const approve = useDemoStore((s) => s.approveExpense);
  const remove = useDemoStore((s) => s.deleteExpense);
  const confirmCompetence = useDemoStore((s) => s.confirmExpenseCompetence);
  /** aprovar, pagar, anular, eliminar */
  const manage = can(session?.role, "expenses.manage");
  /** lançar e corrigir (inclui a colaboradora administrativa) */
  const record = can(session?.role, "expenses.record");
  const className = (id?: string) => (id ? classes.find((c) => c.id === id)?.name : undefined);
  const year = currentYear();
  const { data: budget } = useApi<{ lines: BudgetLineOpt[] }>(can(session?.role, "budget.view") ? `/api/budget?year=${year}` : null);
  const lines = useMemo(() => (budget?.lines ?? []).filter((l) => !l.isGroup && l.kind === "despesa"), [budget]);
  const lineName = (id?: string) => lines.find((l) => l.id === id)?.name;

  const [tab, setTab] = useState<"lista" | "relatorios">("lista");
  const [q, setQ] = useState("");
  const [period, setPeriod] = useState("");
  const [cat, setCat] = useState("");
  const [status, setStatus] = useState("");
  const [supplier, setSupplier] = useState("");
  const [family, setFamily] = useState("");
  const [pending, setPending] = useState<Pending>("");
  const [selected, setSelected] = useState<string[]>([]);
  const [reviewMonth, setReviewMonth] = useState("");
  const [editing, setEditing] = useState<Expense | "new" | null>(null);
  const [paying, setPaying] = useState<Expense | null>(null);
  const [voiding, setVoiding] = useState<Expense | null>(null);
  const [deleting, setDeleting] = useState<Expense | null>(null);
  const [detail, setDetail] = useState<Expense | null>(null);
  // filtros vindos do dashboard / dos mapas (?familia=…&periodo=…&estado=…&nova=1)
  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect */
    if (sp.get("familia")) setFamily(sp.get("familia")!);
    if (sp.get("periodo")) setPeriod(sp.get("periodo")!);
    if (sp.get("estado")) setStatus(sp.get("estado")!);
    if (sp.get("pendencia")) setPending(sp.get("pendencia") as Pending);
    if (sp.get("q")) setQ(sp.get("q")!);
    if (sp.get("nova") === "1" && can(session?.role, "expenses.record")) setEditing("new");
    /* eslint-enable react-hooks/set-state-in-effect */
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const periods = useMemo(() => Array.from(new Set(expenses.map((e) => e.period))).sort().reverse(), [expenses]);
  const months = useMemo(() => Array.from(new Set(expenses.map((e) => competenceOf(e).month))).sort().reverse(), [expenses]);
  const families = useMemo(() => classes.filter((c) => !c.parentId).sort((a, b) => a.position - b.position), [classes]);
  const pendingOf = (e: Expense, p: Pending) =>
    !p || (p === "classificar" ? !e.familyId : p === "competencia" ? competenceOf(e).review : netDifference(e) !== 0);
  const inPeriod = (e: Expense) => {
    if (!period) return true;
    if (period.includes("-T")) return e.period === period;
    if (period.length === 7) return competenceOf(e).month === period;
    return competenceOf(e).month.startsWith(period);
  };
  const rows = useMemo(
    () =>
      expenses
        .filter((e) => inPeriod(e) && (!cat || e.category === cat) && (!status || statusOf(e) === status || (status === "por_pagar" && ["pendente", "aprovada", "parcialmente_paga"].includes(statusOf(e)))) && (!supplier || e.supplierId === supplier || (supplier === "__ocasional" && supplierKindOf(e) === "ocasional")))
        .filter((e) => (!family || (family === "__por_classificar" ? !e.familyId : e.familyId === family)) && pendingOf(e, pending))
        .filter((e) => includesText([e.description, e.supplierName, e.nif, e.invoiceRef, e.category, lineName(e.budgetLineId), className(e.familyId), className(e.subfamilyId)], q))
        .sort((a, b) => b.date.localeCompare(a.date)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [expenses, period, cat, status, supplier, family, pending, q, lines, classes],
  );
  const valid = rows.filter((e) => e.status !== "anulada");
  const sum = (f: (e: Expense) => number) => sumKz(valid.map(f));
  const maint = sumKz(valid.filter((e) => e.category === "Manutenção" || e.category === "Elevadores").map((e) => e.amount));
  const counts = {
    classificar: valid.filter((e) => !e.familyId).length,
    competencia: valid.filter((e) => competenceOf(e).review).length,
    liquido: valid.filter((e) => netDifference(e) !== 0).length,
  };
  const reviewable = rows.filter((e) => e.status !== "anulada" && competenceOf(e).review);

  const act = (fn: () => void, ok: string) => {
    try {
      fn();
      toast.success(ok);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };

  const exportRows = () =>
    rows.map((e) => [formatDate(e.date), competenceOf(e).month + (competenceOf(e).review ? " (por rever)" : ""), e.supplierName ?? "", supplierKindOf(e) === "ocasional" ? "Outros fornecedores" : supplierKindOf(e) === "habitual" ? "Habitual" : "", e.nif ?? "", e.invoiceRef ?? "", e.invoiceDate ?? "", e.paymentDate ?? "", e.description, className(e.familyId) ?? "Por classificar", className(e.subfamilyId) ?? "", e.category, lineName(e.budgetLineId) ?? "", e.costCenter ?? "", e.amount, e.vat ?? 0, e.withholding ?? 0, total(e), e.paidAmount ?? (e.status ? 0 : total(e)), statusLabel(statusOf(e))]);
  const HEAD = ["Data", "Competência", "Fornecedor", "Tipo de fornecedor", "NIF", "Factura", "Data factura", "Data pagamento", "Descrição", "Família", "Subfamília", "Categoria (indicadores)", "Rubrica", "Centro de custo", "Valor (Kz)", "IVA (Kz)", "Retenção (Kz)", "Líquido (Kz)", "Pago (Kz)", "Estado"];

  const exportPdf = async () => {
    const { downloadReportPdf } = await import("@/lib/report-pdf");
    const byCat = EXPENSE_CATEGORIES.map((c) => ({ c, v: valid.filter((e) => e.category === c).reduce((a, e) => a + e.amount, 0) })).filter((x) => x.v > 0);
    await downloadReportPdf({
      title: "Relatório de Despesas",
      subtitle: "Despesas, IVA, retenções e pagamentos",
      period: period ? (period.includes("-T") ? formatQuarter(period) : period) : "Todos os períodos",
      author: `${session?.name ?? ""} — ${session?.title ?? ""}`,
      fileName: `Relatorio_Despesas_${period || "todos"}.pdf`,
      kpis: [
        { label: "Despesas (valor)", value: formatKz(sum((e) => e.amount)) },
        { label: "IVA", value: formatKz(sum((e) => e.vat ?? 0)) },
        { label: "Retenção", value: formatKz(sum((e) => e.withholding ?? 0)) },
        { label: "Líquido", value: formatKz(sum(total)) },
      ],
      charts: [{ title: "Despesas por categoria", categories: byCat.map((x) => x.c), series: [{ label: "Valor", values: byCat.map((x) => x.v) }], unit: "kz" }],
      summary: [`${valid.length} despesas no período seleccionado (anuladas excluídas).`],
      pending: valid.filter((e) => e.status === "pendente" || e.status === "aprovada" || e.status === "parcialmente_paga").map((e) => `${e.description} — ${formatKz(total(e) - (e.paidAmount ?? 0))} por pagar`),
      recommendations: [],
      tables: [{ title: "Despesas", head: ["Data", "Fornecedor", "Factura", "Descrição", "Valor", "IVA", "Ret.", "Líquido"], rows: valid.map((e) => [formatDate(e.date), e.supplierName ?? "—", e.invoiceRef ?? "—", e.description, formatKz(e.amount), formatKz(e.vat ?? 0), formatKz(e.withholding ?? 0), formatKz(total(e))]) }],
    });
  };

  return (
    <>
      <PageHeader
        eyebrow="Gestão Financeira"
        title="Despesas"
        description={
          record
            ? "Cada despesa é registada uma vez: fornecedor habitual ou ocasional, família e subfamília, competência do mapa, datas da factura e do pagamento, IVA, retenção e líquido pago. Os mapas mensal e trimestral são gerados a partir destes lançamentos."
            : "Consulta das despesas do condomínio em modo de supervisão (sem registo nem alteração)."
        }
        actions={
          <div className="flex flex-wrap gap-2">
            <Link href="/painel/despesas/mapas" className={buttonClass("outline")}>
              <Table2 className="h-4 w-4" /> Mapas
            </Link>
            <Link href="/painel/despesas/familias" className={buttonClass("outline")}>
              <Tags className="h-4 w-4" /> Famílias
            </Link>
            {record && (
              <Button onClick={() => setEditing("new")}>
                <Plus className="h-4 w-4" /> Nova despesa
              </Button>
            )}
            <Button variant="outline" onClick={() => void downloadXlsx(`laguna-despesas-${period || "todas"}.xlsx`, [{ name: "Despesas", head: HEAD, rows: exportRows(), money: [14, 15, 16, 17, 18] }])}>
              <FileSpreadsheet className="h-4 w-4" /> Excel
            </Button>
            <Button variant="outline" onClick={() => void exportPdf()}>
              <FileDown className="h-4 w-4" /> PDF
            </Button>
          </div>
        }
      />
      <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        <Field label="Período (competência)" className="sm:w-48">
          <Select value={period} onChange={(e) => setPeriod(e.target.value)} aria-label="Período">
            <option value="">Todos</option>
            <optgroup label="Mês de competência">
              {months.map((m) => (
                <option key={m} value={m}>
                  {monthLabel(m)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Trimestre">
              {periods.map((p) => (
                <option key={p} value={p}>
                  {formatQuarter(p)}
                </option>
              ))}
            </optgroup>
            <optgroup label="Ano">
              {Array.from(new Set(periods.map((p) => p.slice(0, 4)))).map((y) => (
                <option key={y} value={y}>
                  {y}
                </option>
              ))}
            </optgroup>
          </Select>
        </Field>
        <Field label="Família" className="sm:w-52">
          <Select value={family} onChange={(e) => setFamily(e.target.value)} aria-label="Família">
            <option value="">Todas</option>
            {families.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
                {c.active ? "" : " (inactiva)"}
              </option>
            ))}
            <option value="__por_classificar">Por classificar</option>
          </Select>
        </Field>
        <Field label="Categoria (indicadores)" className="sm:w-48">
          <Select value={cat} onChange={(e) => setCat(e.target.value)} aria-label="Categoria">
            <option value="">Todas</option>
            {EXPENSE_CATEGORIES.map((c) => (
              <option key={c}>{c}</option>
            ))}
          </Select>
        </Field>
        <Field label="Fornecedor" className="sm:w-56">
          <Select value={supplier} onChange={(e) => setSupplier(e.target.value)} aria-label="Fornecedor">
            <option value="">Todos</option>
            <option value="__ocasional">Outros fornecedores (ocasionais)</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado" className="sm:w-44">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
            <option value="">Todos</option>
            <option value="por_pagar">Por pagar (pendente, aprovada ou parcial)</option>
            {(["pendente", "aprovada", "parcialmente_paga", "paga", "anulada", "legado"] as const).map((s) => (
              <option key={s} value={s}>
                {statusLabel(s)}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Pendências" className="sm:w-56">
          <Select value={pending} onChange={(e) => setPending(e.target.value as Pending)} aria-label="Pendências">
            <option value="">Todas as despesas</option>
            <option value="classificar">Por classificar ({counts.classificar})</option>
            <option value="competencia">Competência por rever ({counts.competencia})</option>
            <option value="liquido">Líquido ≠ cálculo ({counts.liquido})</option>
          </Select>
        </Field>
      </div>
      {(counts.classificar > 0 || counts.competencia > 0) && (
        <div className="mb-4 flex items-start gap-2 rounded-2xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
          <p>
            {counts.classificar > 0 && <>{counts.classificar} lançamento(s) por classificar (família/subfamília). </>}
            {counts.competencia > 0 && <>{counts.competencia} lançamento(s) anteriores com competência por rever — contam no mês da data do registo até serem confirmados. </>}
            Todos continuam incluídos nos totais.
          </p>
        </div>
      )}
      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-5">
        <StatCard index={0} highlight label="Despesas (valor)" value={formatKz2(sum((e) => e.amount))} icon={Wallet} hint={`${valid.length} registos`} />
        <StatCard index={1} label="IVA" value={formatKz2(sum((e) => e.vat ?? 0))} icon={Receipt} tone="info" />
        <StatCard index={2} label="Retenção na fonte" value={formatKz2(sum((e) => e.withholding ?? 0))} icon={Receipt} tone="gold" />
        <StatCard index={3} label="Líquido pago" value={formatKz2(sum((e) => e.paidAmount ?? (e.status ? 0 : total(e))))} icon={HandCoins} tone="success" hint={`por pagar ${formatKz2(sum((e) => (e.status && e.status !== "paga" ? subKz(total(e), e.paidAmount ?? 0) : 0)))}`} />
        <StatCard index={4} label="Manutenção e elevadores" value={formatKz2(maint)} icon={Wrench} tone="navy" />
      </div>
      <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[{ id: "lista", label: "Lançamentos" }, { id: "relatorios", label: "Relatórios" }]} />
      {tab === "lista" ? (
        <Card>
          <Toolbar>
            <SearchInput value={q} onChange={setQ} placeholder="Descrição, fornecedor, NIF, factura, família…" className="sm:w-80" />
            {record && pending === "competencia" && reviewable.length > 0 && (
              <div className="flex flex-wrap items-end gap-2">
                <Input type="month" value={reviewMonth} onChange={(e) => setReviewMonth(e.target.value)} aria-label="Competência a confirmar" className="w-44" />
                <Button
                  variant="outline"
                  disabled={!reviewMonth || !selected.length}
                  onClick={() =>
                    act(() => {
                      confirmCompetence(selected, reviewMonth);
                      setSelected([]);
                    }, "Competência confirmada")
                  }
                >
                  Confirmar competência ({selected.length})
                </Button>
              </div>
            )}
          </Toolbar>
          <DataTable
            rows={rows}
            rowKey={(e) => e.id}
            pageSize={15}
            onRowClick={setDetail}
            columns={[
              ...(record && pending === "competencia"
                ? [
                    {
                      key: "sel",
                      header: "",
                      cell: (e: Expense) => (
                        <input
                          type="checkbox"
                          aria-label={`Seleccionar ${e.description}`}
                          checked={selected.includes(e.id)}
                          onClick={(ev) => ev.stopPropagation()}
                          onChange={(ev) => setSelected(ev.target.checked ? [...selected, e.id] : selected.filter((x) => x !== e.id))}
                        />
                      ),
                    },
                  ]
                : []),
              {
                key: "d",
                header: "Competência · pagamento",
                cell: (e) => {
                  const c = competenceOf(e);
                  return (
                    <span className="text-xs">
                      <span className={c.review ? "text-amber-700" : "font-medium text-navy-900"}>{monthLabel(c.month)}</span>
                      {c.review && <Badge tone="warning" className="ml-1">por rever</Badge>}
                      <span className="block text-graphite-500">{e.paymentDate ? `pago ${formatDate(e.paymentDate)}` : e.status ? "por pagar" : formatDate(e.date)}</span>
                    </span>
                  );
                },
              },
              {
                key: "desc",
                header: "Descrição",
                primary: true,
                cell: (e) => (
                  <span className="font-medium text-navy-900">
                    {e.description}
                    {e.payrollSheetId && (
                      <Badge tone="info" className="ml-1">
                        <Link2 className="h-3 w-3" /> folha salarial
                      </Badge>
                    )}
                    <span className="block text-xs font-normal text-graphite-500">
                      {e.supplierName ?? "Sem fornecedor"}
                      {supplierKindOf(e) === "ocasional" ? " (ocasional)" : ""}
                      {e.nif ? ` · NIF ${e.nif}` : ""}
                      {e.invoiceRef ? ` · ${e.invoiceRef}` : ""}
                    </span>
                  </span>
                ),
              },
              {
                key: "f",
                header: "Família / subfamília",
                hideOnMobile: true,
                cell: (e) =>
                  e.familyId ? (
                    <span className="text-xs">
                      {className(e.familyId)}
                      <span className="block text-graphite-500">{className(e.subfamilyId) ?? "—"}</span>
                    </span>
                  ) : (
                    <Badge tone="gold">Por classificar · {e.category}</Badge>
                  ),
              },
              { key: "v", header: "Valor", align: "right", cell: (e) => <span className="tabular-nums">{formatKz2(e.amount)}</span> },
              {
                key: "l",
                header: "Líquido",
                align: "right",
                hideOnMobile: true,
                cell: (e) => (
                  <span className="tabular-nums">
                    {formatKz2(total(e))}
                    {netDifference(e) !== 0 && <span className="block text-[11px] text-amber-700">≠ cálculo ({netDifference(e).toFixed(2)})</span>}
                  </span>
                ),
              },
              { key: "s", header: "Estado", cell: (e) => <StatusBadge status={statusOf(e) === "legado" ? "paga" : statusOf(e)} /> },
              ...(record
                ? [
                    {
                      key: "x",
                      header: "",
                      align: "right" as const,
                      cell: (e: Expense) => (
                        <div className="flex justify-end gap-0.5" onClick={(ev) => ev.stopPropagation()}>
                          {e.status !== "anulada" && (
                            <IconBtn label="Corrigir" onClick={() => setEditing(e)}>
                              <Pencil className="h-4 w-4" />
                            </IconBtn>
                          )}
                          {manage && e.status === "pendente" && (
                            <IconBtn label="Aprovar" onClick={() => act(() => approve(e.id), "Despesa aprovada")}>
                              <CheckCircle2 className="h-4 w-4 text-emerald-700" />
                            </IconBtn>
                          )}
                          {manage && (e.status === "pendente" || e.status === "aprovada" || e.status === "parcialmente_paga") && (
                            <IconBtn label="Registar pagamento" onClick={() => setPaying(e)}>
                              <HandCoins className="h-4 w-4" />
                            </IconBtn>
                          )}
                          {manage && e.status !== "anulada" && (
                            <IconBtn label="Anular" danger onClick={() => setVoiding(e)}>
                              <Ban className="h-4 w-4" />
                            </IconBtn>
                          )}
                          {manage && e.status === "pendente" && !(e.payments ?? []).length && (
                            <IconBtn label="Eliminar" danger onClick={() => setDeleting(e)}>
                              <Trash2 className="h-4 w-4" />
                            </IconBtn>
                          )}
                        </div>
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </Card>
      ) : (
        <Reports rows={valid} lineName={lineName} className={className} />
      )}
      {editing && <ExpenseForm expense={editing === "new" ? null : editing} lines={lines} classes={classes} onClose={() => setEditing(null)} />}
      {paying && <PayModal expense={paying} onClose={() => setPaying(null)} />}
      {voiding && <VoidModal expense={voiding} onClose={() => setVoiding(null)} />}
      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title="Eliminar despesa?"
        description={deleting ? `${deleting.description} — só despesas pendentes sem pagamentos podem ser eliminadas. A eliminação fica na auditoria.` : ""}
        confirmLabel="Eliminar"
        onConfirm={() => {
          if (deleting) act(() => remove(deleting.id), "Despesa eliminada");
          setDeleting(null);
        }}
      />
      <Modal open={!!detail} onClose={() => setDetail(null)} size="lg" title={detail?.description} description={detail ? `${detail.supplierName ?? detail.category} · ${formatDate(detail.date)}` : ""}>
        {detail && (
          <div className="space-y-4 text-sm">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
              {(
                [
                  ["Fornecedor", `${detail.supplierName ?? "—"}${supplierKindOf(detail) === "ocasional" ? " (outros fornecedores)" : supplierKindOf(detail) === "habitual" ? " (habitual)" : ""}`],
                  ["NIF", detail.nif ?? "—"],
                  ["Competência", `${monthLabel(competenceOf(detail).month)}${competenceOf(detail).review ? " — por rever (mês da data do registo)" : ""}`],
                  ["Família", className(detail.familyId) ?? "Por classificar"],
                  ["Subfamília", className(detail.subfamilyId) ?? "—"],
                  ["Factura", detail.invoiceRef ?? "—"],
                  ["Data da factura", detail.invoiceDate ? formatDate(detail.invoiceDate) : "—"],
                  ["Vencimento", detail.dueDate ? formatDate(detail.dueDate) : "—"],
                  ["Data do pagamento", detail.paymentDate ? formatDate(detail.paymentDate) : "—"],
                  ["Categoria (indicadores)", detail.category],
                  ["Rubrica orçamental", lineName(detail.budgetLineId) ?? "por classificar"],
                  ["Centro de custo", detail.costCenter ?? "—"],
                  ["Valor", formatKz2(detail.amount)],
                  ["IVA", formatKz2(detail.vat ?? 0)],
                  ["Retenção", formatKz2(detail.withholding ?? 0)],
                  ["Líquido", `${formatKz2(total(detail))}${netDifference(detail) ? ` (cálculo ${formatKz2(netOf(detail.amount, detail.vat ?? 0, detail.withholding ?? 0))})` : ""}`],
                  ["Pago", formatKz2(detail.paidAmount ?? (detail.status ? 0 : total(detail)))],
                  ["Folha salarial", detail.payrollSheetId ? "Vinculada (Gestão de Pessoal)" : "—"],
                  ["Estado", statusLabel(statusOf(detail))],
                  ["Registada por", detail.createdBy ?? "—"],
                ] as [string, string][]
              ).map(([k, v]) => (
                <div key={k} className="contents">
                  <dt className="text-graphite-500">{k}</dt>
                  <dd className="text-navy-900">{v}</dd>
                </div>
              ))}
            </dl>
            {detail.voidReason && <p className="rounded-xl bg-graphite-50 p-3">Anulada: {detail.voidReason}</p>}
            {detail.notes && <p className="rounded-xl bg-amber-50 p-3 text-amber-900">{detail.notes}</p>}
            {(detail.attachments ?? []).length > 0 && (
              <p>
                Anexos:{" "}
                {detail.attachments!.map((a, i) => (
                  <a key={i} href={fileSrc(a)} target="_blank" rel="noreferrer" className="mr-2 text-navy-700 underline">
                    {a.name}
                  </a>
                ))}
              </p>
            )}
            {detail.source && (
              <details className="rounded-xl bg-graphite-50 p-3 text-xs">
                <summary className="cursor-pointer">Origem: {detail.source.file} (linha {detail.source.row}) — valores originais</summary>
                <pre className="mt-2 whitespace-pre-wrap">{JSON.stringify(detail.source.raw, null, 2)}</pre>
              </details>
            )}
            <div>
              <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wider text-graphite-500 uppercase">
                <History className="h-3.5 w-3.5" /> Histórico
              </p>
              <ol className="space-y-1 text-xs text-graphite-600">
                {(detail.history ?? []).map((h, i) => (
                  <li key={i}>
                    {formatDateTime(h.at)} · <strong>{h.by}</strong> — {h.text}
                  </li>
                ))}
                {!(detail.history ?? []).length && <li>Registo anterior ao histórico detalhado.</li>}
              </ol>
            </div>
          </div>
        )}
      </Modal>
    </>
  );
}

function statusLabel(s: Status) {
  return { pendente: "Pendente", aprovada: "Aprovada", paga: "Paga", parcialmente_paga: "Parcialmente paga", anulada: "Anulada", legado: "Paga (registo anterior)" }[s];
}

function Reports({ rows, lineName, className }: { rows: Expense[]; lineName: (id?: string) => string | undefined; className: (id?: string) => string | undefined }) {
  const [by, setBy] = useState<"mes" | "trimestre" | "ano" | "fornecedor" | "familia" | "categoria" | "rubrica">("mes");
  const key = (e: Expense) =>
    by === "mes"
      ? competenceOf(e).month
      : by === "trimestre"
        ? e.period
        : by === "ano"
          ? competenceOf(e).month.slice(0, 4)
          : by === "fornecedor"
            ? e.supplierName ?? "Sem fornecedor"
            : by === "familia"
              ? className(e.familyId) ?? "Por classificar"
              : by === "categoria"
                ? e.category
                : lineName(e.budgetLineId) ?? "Por classificar";
  const groups = Array.from(
    rows.reduce((m, e) => {
      const k = key(e);
      const g = m.get(k) ?? { k, n: 0, valor: 0, iva: 0, ret: 0, liq: 0 };
      g.n++;
      g.valor = sumKz([g.valor, e.amount]);
      g.iva = sumKz([g.iva, e.vat ?? 0]);
      g.ret = sumKz([g.ret, e.withholding ?? 0]);
      g.liq = sumKz([g.liq, e.netAmount ?? e.amount]);
      m.set(k, g);
      return m;
    }, new Map<string, { k: string; n: number; valor: number; iva: number; ret: number; liq: number }>()),
  )
    .map(([, g]) => g)
    .sort((a, b) => (["mes", "trimestre", "ano"].includes(by) ? a.k.localeCompare(b.k) : b.valor - a.valor));
  const chart = groups.slice(0, 15).map((g) => ({ label: by === "trimestre" ? formatQuarter(g.k, "short") : g.k, value: Math.round(g.valor) }));
  return (
    <div className="space-y-6">
      <Tabs
        className="w-fit max-w-full"
        value={by}
        onChange={setBy}
        tabs={[
          { id: "mes", label: "Por mês" },
          { id: "trimestre", label: "Por trimestre" },
          { id: "ano", label: "Por ano" },
          { id: "fornecedor", label: "Por fornecedor" },
          { id: "familia", label: "Por família" },
          { id: "categoria", label: "Por categoria" },
          { id: "rubrica", label: "Por rubrica" },
        ]}
      />
      <div className="grid grid-cols-1 gap-6 xl:grid-cols-3">
        <Card className="xl:col-span-2">
          <CardHeader title="Despesas (valor)" />
          <CardBody>{["mes", "trimestre", "ano"].includes(by) ? <GroupedBars data={chart.map((c) => ({ label: c.label, valor: c.value }))} series={[{ key: "valor", label: "Valor" }]} /> : <HBars currency data={chart} height={Math.max(220, chart.length * 26)} />}</CardBody>
        </Card>
        <Card>
          <CardHeader title="Distribuição" />
          <CardBody>
            <Donut data={chart.slice(0, 8).map((c) => ({ key: c.label, label: c.label, value: c.value }))} />
          </CardBody>
        </Card>
      </div>
      <Card>
        <div className="scrollbar-thin overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-graphite-100 bg-graphite-50/70 text-[11px] tracking-wider text-graphite-500 uppercase">
                {["Grupo", "N.º", "Valor", "IVA", "Retenção", "Líquido"].map((h) => (
                  <th key={h} className={`px-4 py-2.5 ${h === "Grupo" ? "text-left" : "text-right"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-100">
              {groups.map((g) => (
                <tr key={g.k}>
                  <td className="px-4 py-2 font-medium text-navy-900">{by === "trimestre" ? formatQuarter(g.k) : g.k}</td>
                  <td className="px-4 py-2 text-right">{g.n}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatKz2(g.valor)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatKz2(g.iva)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatKz2(g.ret)}</td>
                  <td className="px-4 py-2 text-right tabular-nums">{formatKz2(g.liq)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}

function ExpenseForm({ expense, lines, classes, onClose }: { expense: Expense | null; lines: BudgetLineOpt[]; classes: ExpenseClass[]; onClose: () => void }) {
  const session = useSession();
  const suppliers = useDemoStore((s) => s.suppliers);
  const add = useDemoStore((s) => s.addExpense);
  const update = useDemoStore((s) => s.updateExpense);
  const saveSupplier = useDemoStore((s) => s.saveSupplier);
  const canSupplier = can(session?.role, "suppliers.manage");
  const legacyCompetence = !!expense && !expense.competence;
  const initialKind = expense ? (supplierKindOf(expense) ?? "") : "habitual";
  const [f, setF] = useState({
    supplierKind: initialKind as "" | "habitual" | "ocasional",
    supplierId: expense?.supplierId ?? "",
    newSupplier: "",
    supplierName: expense && supplierKindOf(expense) === "ocasional" ? (expense.supplierName ?? "") : "",
    nif: expense?.nif ?? "",
    invoiceRef: expense?.invoiceRef ?? "",
    invoiceDate: expense?.invoiceDate ?? "",
    paymentDate: expense?.paymentDate ?? "",
    alreadyPaid: !expense,
    competence: expense?.competence ?? "",
    competenceTouched: !!expense,
    description: expense?.description ?? "",
    familyId: expense?.familyId ?? "",
    subfamilyId: expense?.subfamilyId ?? "",
    dueDate: expense?.dueDate ?? "",
    amount: expense ? String(expense.amount) : "",
    vat: expense?.vat ? String(expense.vat) : "",
    withholding: expense?.withholding ? String(expense.withholding) : "",
    netOverride: expense && netDifference(expense) !== 0 ? String(expense.netAmount) : "",
    budgetLineId: expense?.budgetLineId ?? "",
    costCenter: expense?.costCenter ?? "",
    notes: expense?.notes ?? "",
    note: "",
  });
  const [attachment, setAttachment] = useState<PaymentProof | null>(null);
  const families = classes.filter((c) => !c.parentId && (c.active || c.id === f.familyId)).sort((a, b) => a.position - b.position);
  const subs = classes.filter((c) => c.parentId === f.familyId && (c.active || c.id === f.subfamilyId)).sort((a, b) => a.position - b.position);
  const calc = netOf(Number(f.amount) || 0, Number(f.vat) || 0, Number(f.withholding) || 0);
  const net = f.netOverride !== "" ? Number(f.netOverride) || 0 : calc;
  const diff = subKz(net, calc);
  // competência por omissão: mês do pagamento (ou da factura) até ser escolhida explicitamente
  const autoCompetence = (f.paymentDate || f.invoiceDate || todayISO()).slice(0, 7);
  const competence = f.competenceTouched ? f.competence : autoCompetence;
  const set = (patch: Partial<typeof f>) => setF((cur) => ({ ...cur, ...patch }));

  const save = () => {
    try {
      if (!f.familyId) throw new Error("Seleccione a família da despesa.");
      if (subs.length && !f.subfamilyId) throw new Error("Seleccione a subfamília.");
      if (!expense && f.alreadyPaid && !f.paymentDate) throw new Error("Indique a data do pagamento (ou desmarque “Já paga”).");
      let supplierId: string | undefined;
      let supplierName: string | undefined;
      if (f.supplierKind === "habitual") {
        supplierId = f.supplierId || undefined;
        if (!supplierId && f.newSupplier.trim()) {
          const s = saveSupplier({ id: "", name: f.newSupplier.trim(), nif: f.nif || undefined, active: true, createdAt: "" });
          supplierId = s.id;
        }
        if (!supplierId) throw new Error("Seleccione o fornecedor habitual (ou escolha “Outros fornecedores”).");
        supplierName = suppliers.find((s) => s.id === supplierId)?.name ?? f.newSupplier.trim();
      } else if (f.supplierKind === "ocasional") {
        supplierName = f.supplierName.trim();
        if (!supplierName) throw new Error("Identifique o prestador ocasional.");
      }
      const fam = classes.find((c) => c.id === f.familyId);
      const data = {
        date: f.paymentDate || f.invoiceDate || expense?.date || todayISO(),
        description: f.description.trim(),
        category: (fam?.legacyCategory ?? expense?.category ?? "Administração") as ExpenseCategory,
        familyId: f.familyId,
        subfamilyId: f.subfamilyId || undefined,
        supplierKind: f.supplierKind || undefined,
        supplierId,
        supplierName,
        nif: f.nif.trim() || undefined,
        invoiceRef: f.invoiceRef.trim() || undefined,
        invoiceDate: f.invoiceDate || undefined,
        dueDate: f.dueDate || undefined,
        amount: Number(f.amount),
        vat: Number(f.vat) || 0,
        withholding: Number(f.withholding) || 0,
        netAmount: f.netOverride !== "" ? Number(f.netOverride) : undefined,
        budgetLineId: f.budgetLineId || undefined,
        costCenter: f.costCenter.trim() || undefined,
        notes: f.notes.trim() || undefined,
      };
      if (expense) {
        const patch: Partial<Expense> = { ...data, ...(attachment ? { attachments: [...(expense.attachments ?? []), attachment] } : {}) };
        if (!legacyCompetence || f.competence) patch.competence = competence;
        if (expense.paymentDate || f.paymentDate) patch.paymentDate = f.paymentDate || undefined;
        if (f.netOverride === "") patch.netAmount = netOf(data.amount, data.vat, data.withholding);
        update(expense.id, patch, f.note || undefined);
        toast.success("Despesa corrigida (alterações no histórico).");
      } else {
        add({ ...data, competence, paymentDate: f.paymentDate || undefined, attachments: attachment ? [attachment] : undefined, status: f.alreadyPaid ? "paga" : "pendente" });
        toast.success(f.alreadyPaid ? "Despesa registada como paga." : "Despesa registada (pendente de aprovação).");
      }
      onClose();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="xl"
      title={expense ? "Corrigir despesa" : "Nova despesa"}
      description="Obrigatórios: descrição, família (e subfamília), competência e valor. A classificação é independente do tipo de fornecedor."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={save}>Guardar</Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-3" data-testid="expense-form">
        <p className="text-xs font-semibold tracking-wider text-graphite-500 uppercase sm:col-span-3">Entidade</p>
        <Field label="Fornecedor" required>
          <Select value={f.supplierKind} onChange={(e) => set({ supplierKind: e.target.value as typeof f.supplierKind })} aria-label="Tipo de fornecedor">
            <option value="habitual">Fornecedor habitual</option>
            <option value="ocasional">Outros fornecedores (ocasional)</option>
            {expense && !supplierKindOf(expense) && <option value="">Sem fornecedor (registo anterior)</option>}
          </Select>
        </Field>
        {f.supplierKind === "habitual" && (
          <>
            <Field label="Fornecedor habitual" required>
              <Select value={f.supplierId} onChange={(e) => set({ supplierId: e.target.value, nif: suppliers.find((s) => s.id === e.target.value)?.nif ?? f.nif })} aria-label="Fornecedor habitual">
                <option value="">{canSupplier ? "— novo fornecedor —" : "— seleccione —"}</option>
                {suppliers
                  .filter((s) => s.active || s.id === f.supplierId)
                  .map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
              </Select>
            </Field>
            {!f.supplierId && canSupplier ? (
              <Field label="Novo fornecedor habitual" hint="Fica no cadastro de fornecedores">
                <Input value={f.newSupplier} onChange={(e) => set({ newSupplier: e.target.value })} />
              </Field>
            ) : (
              <div className="hidden sm:block" />
            )}
          </>
        )}
        {f.supplierKind === "ocasional" && (
          <Field label="Prestador ocasional" required hint="Identificação manual (não entra no cadastro)" className="sm:col-span-2">
            <Input name="supplierName" value={f.supplierName} onChange={(e) => set({ supplierName: e.target.value })} placeholder="Nome do prestador" />
          </Field>
        )}
        {f.supplierKind === "" && <div className="hidden sm:col-span-2 sm:block" />}
        <Field label="NIF" hint="Quando disponível">
          <Input name="nif" value={f.nif} onChange={(e) => set({ nif: e.target.value })} />
        </Field>
        <Field label="Ref. da factura" hint="Opcional">
          <Input name="invoiceRef" value={f.invoiceRef} onChange={(e) => set({ invoiceRef: e.target.value })} />
        </Field>
        <Field label="Data da factura" hint="Opcional">
          <Input type="date" name="invoiceDate" value={f.invoiceDate} onChange={(e) => set({ invoiceDate: e.target.value })} />
        </Field>

        <p className="mt-2 text-xs font-semibold tracking-wider text-graphite-500 uppercase sm:col-span-3">Despesa e classificação</p>
        <Field label="Descrição" required className="sm:col-span-3">
          <Input name="description" value={f.description} onChange={(e) => set({ description: e.target.value })} />
        </Field>
        <Field label="Família" required>
          <Select value={f.familyId} onChange={(e) => set({ familyId: e.target.value, subfamilyId: "" })} aria-label="Família">
            <option value="">— seleccione —</option>
            {families.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Subfamília" required={subs.length > 0}>
          <Select value={f.subfamilyId} onChange={(e) => set({ subfamilyId: e.target.value })} aria-label="Subfamília" disabled={!subs.length}>
            <option value="">{subs.length ? "— seleccione —" : "—"}</option>
            {subs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Competência (mês do mapa)" required hint={legacyCompetence && !f.competence ? "Registo anterior: competência por rever" : "Independente das datas da factura e do pagamento"}>
          <Input type="month" name="competence" value={competence} onChange={(e) => set({ competence: e.target.value, competenceTouched: true })} />
        </Field>

        <p className="mt-2 text-xs font-semibold tracking-wider text-graphite-500 uppercase sm:col-span-3">Valores (Kz) e pagamento</p>
        <Field label="Valor base (Kz)" required>
          <Input name="amount" type="number" min={0} step="0.01" value={f.amount} onChange={(e) => set({ amount: e.target.value })} />
        </Field>
        <Field label="IVA (Kz)" hint="0 quando não aplicável">
          <Input name="vat" type="number" min={0} step="0.01" value={f.vat} onChange={(e) => set({ vat: e.target.value })} />
        </Field>
        <Field label="Retenção (Kz)" hint="0 quando não aplicável">
          <Input name="withholding" type="number" min={0} step="0.01" value={f.withholding} onChange={(e) => set({ withholding: e.target.value })} />
        </Field>
        <Field label="Líquido pago (Kz)" hint={`Cálculo: ${formatKz2(calc)} — preencha só se o valor apurado for diferente`}>
          <Input name="netAmount" type="number" min={0} step="0.01" value={f.netOverride} placeholder={calc.toFixed(2)} onChange={(e) => set({ netOverride: e.target.value })} />
        </Field>
        {!expense ? (
          <label className="flex items-center gap-2 self-end pb-2 text-sm text-graphite-700">
            <input type="checkbox" checked={f.alreadyPaid} onChange={(e) => set({ alreadyPaid: e.target.checked })} /> Já paga (consta do mapa de pagamentos)
          </label>
        ) : (
          <div className="hidden sm:block" />
        )}
        <Field label="Data do pagamento" required={!expense && f.alreadyPaid} hint={expense?.status && expense.status !== "paga" ? "Use “Registar pagamento” para pagar" : "Data efectiva (visão de caixa)"}>
          <Input type="date" name="paymentDate" max={todayISO()} value={f.paymentDate} disabled={!!expense && expense.status !== undefined && expense.status !== "paga"} onChange={(e) => set({ paymentDate: e.target.value })} />
        </Field>
        <p className={`rounded-xl px-3 py-2 text-sm sm:col-span-3 ${diff !== 0 ? "bg-amber-50 text-amber-900" : "bg-graphite-50"}`}>
          Líquido: <strong>{formatKz2(net)}</strong> (valor + IVA − retenção = {formatKz2(calc)})
          {diff !== 0 && <> · diferença de {diff.toFixed(2)} Kz registada como valor apurado pela administração (a conferir com o Excel original).</>}
          {!expense && f.paymentDate && f.paymentDate.slice(0, 7) !== competence && <> · Pagamento em {monthLabel(f.paymentDate.slice(0, 7))}, competência {monthLabel(competence)}.</>}
        </p>

        <p className="mt-2 text-xs font-semibold tracking-wider text-graphite-500 uppercase sm:col-span-3">Outros dados</p>
        {lines.length > 0 && (
          <Field label="Rubrica orçamental" hint="Opcional" className="sm:col-span-2">
            <Select value={f.budgetLineId} onChange={(e) => set({ budgetLineId: e.target.value })} aria-label="Rubrica">
              <option value="">Por classificar</option>
              {lines.map((l) => (
                <option key={l.id} value={l.id}>
                  {l.name}
                </option>
              ))}
            </Select>
          </Field>
        )}
        <Field label="Centro de custo" hint="Opcional">
          <Input value={f.costCenter} onChange={(e) => set({ costCenter: e.target.value })} placeholder="Ex.: Bloco 03, Piscina" />
        </Field>
        <Field label="Vencimento" hint="Opcional">
          <Input type="date" value={f.dueDate} onChange={(e) => set({ dueDate: e.target.value })} />
        </Field>
        <Field label="Observações" hint="Opcional" className="sm:col-span-2">
          <Textarea rows={2} value={f.notes} onChange={(e) => set({ notes: e.target.value })} />
        </Field>
        <div>
          <p className="mb-1.5 text-xs font-medium text-graphite-700">Anexo (factura) — opcional</p>
          <ProofInput value={attachment} onChange={setAttachment} label="Carregar factura" />
        </div>
        {expense && (
          <Field label="Motivo da correcção" hint="Fica no histórico" className="sm:col-span-3">
            <Input value={f.note} onChange={(e) => set({ note: e.target.value })} />
          </Field>
        )}
      </div>
    </Modal>
  );
}

function PayModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const pay = useDemoStore((s) => s.payExpense);
  const due = subKz(total(expense), expense.paidAmount ?? 0);
  const [f, setF] = useState({ date: todayISO(), amount: String(due), method: "transferencia" as PaymentMethod, reference: "" });
  return (
    <Modal
      open
      onClose={onClose}
      title="Registar pagamento da despesa"
      description={`${expense.description} · em falta ${formatKz(due)}`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => {
              try {
                pay(expense.id, { date: f.date, amount: Number(f.amount), method: f.method, reference: f.reference || undefined });
                toast.success("Pagamento registado.");
                onClose();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Erro");
              }
            }}
          >
            Registar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Data">
          <Input type="date" value={f.date} max={todayISO()} onChange={(e) => setF({ ...f, date: e.target.value })} />
        </Field>
        <Field label="Valor (Kz)" hint="Pode ser parcial">
          <Input type="number" min={0} step="0.01" max={due} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} />
        </Field>
        <Field label="Método">
          <Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value as PaymentMethod })}>
            {(Object.keys(METHOD_LABELS) as PaymentMethod[]).map((m) => (
              <option key={m} value={m}>
                {METHOD_LABELS[m]}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Referência" hint="Opcional">
          <Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}

function VoidModal({ expense, onClose }: { expense: Expense; onClose: () => void }) {
  const voidExpense = useDemoStore((s) => s.voidExpense);
  const [reason, setReason] = useState("");
  return (
    <Modal
      open
      onClose={onClose}
      title="Anular despesa"
      description={`${expense.description} — o registo é mantido com o estado Anulada (não é apagado).`}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            variant="danger"
            onClick={() => {
              try {
                voidExpense(expense.id, reason);
                toast.success("Despesa anulada.");
                onClose();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Erro");
              }
            }}
          >
            Anular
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
