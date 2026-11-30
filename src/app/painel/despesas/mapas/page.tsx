"use client";

import { AlertTriangle, CheckCircle2, FileSpreadsheet, FileText, Printer } from "lucide-react";
import Link from "next/link";
import { Fragment, useEffect, useMemo, useState } from "react";
import { useDemoStore } from "@/store/demo-store";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { MAP_HEAD, MONTH_NAMES, competenceOf, mapExportRows, monthKey, monthLabel, monthlyMap, quarterMap, quarterOfMonth, UNCLASSIFIED_ID, type MapBasis, type MonthlyMap, type Totals } from "@/domain/expense-maps";
import { formatNum2 } from "@/lib/money";
import { downloadXlsx } from "@/lib/excel-export";
import { formatDate, todayISO } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Select } from "@/components/ui/field";
import { Tabs } from "@/components/ui/tabs";
import { Badge } from "@/components/ui/badge";
import { LandscapePrint, PrintHeader, SignatureBlock } from "@/components/app/print-blocks";

const BASIS_LABEL: Record<MapBasis, string> = { competencia: "Por competência (mês do mapa)", pagamento: "Por data de pagamento (caixa)" };
const th = "px-2 py-2 text-[11px] font-semibold tracking-wider text-graphite-500 uppercase print:text-black";
const td = "px-2 py-1.5 align-top";

/** Mapa mensal e consolidado trimestral gerados a partir dos lançamentos de Despesas. */
export default function MapasPage() {
  const session = useSession();
  const expenses = useDemoStore((s) => s.expenses);
  const classes = useDemoStore((s) => s.expenseClasses);
  const now = todayISO();
  const [tab, setTab] = useState<"mensal" | "trimestral">("mensal");
  const [year, setYear] = useState(Number(now.slice(0, 4)));
  const [month, setMonth] = useState(Number(now.slice(5, 7)));
  const [quarter, setQuarter] = useState(quarterOfMonth(Number(now.slice(5, 7))));
  const [basis, setBasis] = useState<MapBasis>("competencia");
  const [measure, setMeasure] = useState<"net" | "amount">("net");

  useEffect(() => {
    const sp = new URLSearchParams(window.location.search);
    /* eslint-disable react-hooks/set-state-in-effect */
    if (sp.get("ano")) setYear(Number(sp.get("ano")));
    if (sp.get("mes")) setMonth(Number(sp.get("mes")));
    if (sp.get("trimestre")) {
      setQuarter(Number(sp.get("trimestre")));
      setTab("trimestral");
    }
    if (sp.get("visao") === "pagamento") setBasis("pagamento");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, []);

  const years = useMemo(() => {
    const ys = new Set<number>([Number(now.slice(0, 4))]);
    expenses.forEach((e) => {
      ys.add(Number(competenceOf(e).month.slice(0, 4)));
      if (e.paymentDate) ys.add(Number(e.paymentDate.slice(0, 4)));
    });
    return [...ys].sort((a, b) => b - a);
  }, [expenses, now]);

  const mMap = useMemo(() => monthlyMap(expenses, classes, monthKey(year, month), basis), [expenses, classes, year, month, basis]);
  const qMap = useMemo(() => quarterMap(expenses, classes, year, quarter, basis), [expenses, classes, year, quarter, basis]);
  const csvUrl = tab === "mensal" ? `/api/expenses/map?year=${year}&month=${month}&basis=${basis}&format=csv` : `/api/expenses/quarter?year=${year}&quarter=${quarter}&basis=${basis}&format=csv`;
  const preparedBy = session ? `${session.name} — ${session.title}` : undefined;

  const exportXlsx = () =>
    tab === "mensal"
      ? downloadXlsx(`mapa-despesas-${mMap.month}-${basis}.xlsx`, [
          { name: `Mapa ${mMap.month}`, head: MAP_HEAD, rows: [...mapExportRows(mMap), ["", "TOTAL", "", "", "", "", "", "", "", "", "", mMap.totals.amount, mMap.totals.vat, mMap.totals.withholding, mMap.totals.net, mMap.totals.paid, ""]], money: [11, 12, 13, 14, 15] },
          { name: "Resumo por família", head: ["Família", "Subfamília", "N.º", "Valor (Kz)", "IVA (Kz)", "Retenção (Kz)", "Líquido (Kz)"], rows: mMap.families.flatMap((f) => [[f.name, "", f.count, f.amount, f.vat, f.withholding, f.net], ...f.subfamilies.map((s) => ["", s.name, s.count, s.amount, s.vat, s.withholding, s.net])]), money: [3, 4, 5, 6] },
        ])
      : downloadXlsx(`consolidado-despesas-${year}-T${quarter}-${basis}.xlsx`, [
          {
            name: `T${quarter} ${year}`,
            head: ["Família", ...qMap.months.map((m) => monthLabel(m.month)), "Trimestre"],
            rows: [...qMap.families.map((f) => [f.name, ...f.byMonth.map((b) => b[measure]), f.total[measure]]), ["TOTAL", ...qMap.byMonth.map((b) => b[measure]), qMap.total[measure]]],
            money: [1, 2, 3, 4],
          },
        ]);

  return (
    <div className="print-root">
      <LandscapePrint />
      <div className="no-print">
        <PageHeader
          eyebrow="Gestão Financeira"
          title="Mapas de despesas"
          description="Mapa mensal e consolidado trimestral gerados a partir dos lançamentos de Despesas (cada despesa é registada uma vez). Anuladas excluídas."
          actions={
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => window.print()}>
                <Printer className="h-4 w-4" /> Imprimir
              </Button>
              <Button variant="outline" onClick={() => void exportXlsx()}>
                <FileSpreadsheet className="h-4 w-4" /> Excel
              </Button>
              <a href={csvUrl} className={buttonClass("outline")}>
                <FileText className="h-4 w-4" /> CSV
              </a>
            </div>
          }
        />
        <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
          <Field label="Ano" className="sm:w-28">
            <Select value={year} onChange={(e) => setYear(Number(e.target.value))} aria-label="Ano">
              {years.map((y) => (
                <option key={y}>{y}</option>
              ))}
            </Select>
          </Field>
          {tab === "mensal" ? (
            <Field label="Mês" className="sm:w-40">
              <Select value={month} onChange={(e) => setMonth(Number(e.target.value))} aria-label="Mês">
                {MONTH_NAMES.map((n, i) => (
                  <option key={n} value={i + 1}>
                    {n}
                  </option>
                ))}
              </Select>
            </Field>
          ) : (
            <Field label="Trimestre" className="sm:w-40">
              <Select value={quarter} onChange={(e) => setQuarter(Number(e.target.value))} aria-label="Trimestre">
                {[1, 2, 3, 4].map((q) => (
                  <option key={q} value={q}>
                    {q}.º Trimestre
                  </option>
                ))}
              </Select>
            </Field>
          )}
          <Field label="Visão" className="col-span-2 sm:w-72">
            <Select value={basis} onChange={(e) => setBasis(e.target.value as MapBasis)} aria-label="Visão">
              <option value="competencia">{BASIS_LABEL.competencia}</option>
              <option value="pagamento">{BASIS_LABEL.pagamento}</option>
            </Select>
          </Field>
          {tab === "trimestral" && (
            <Field label="Montante" className="sm:w-40">
              <Select value={measure} onChange={(e) => setMeasure(e.target.value as "net" | "amount")} aria-label="Montante">
                <option value="net">Líquido</option>
                <option value="amount">Valor base</option>
              </Select>
            </Field>
          )}
        </div>
        <Tabs className="mb-4 w-fit" value={tab} onChange={setTab} tabs={[{ id: "mensal", label: "Mapa mensal" }, { id: "trimestral", label: "Consolidado trimestral" }]} />
      </div>
      {tab === "mensal" ? (
        <MonthlyView m={mMap} preparedBy={preparedBy} />
      ) : (
        <Card className="print-area">
          <PrintHeader title={`Consolidado trimestral de despesas — ${quarter}.º Trimestre ${year}`} subtitle={`${BASIS_LABEL[basis]} · ${measure === "net" ? "líquido" : "valor base"} em Kz`} />
          <CardHeader
            className="no-print"
            title={`${quarter}.º Trimestre ${year}`}
            description={`${BASIS_LABEL[basis]} · ${measure === "net" ? "líquido" : "valor base"} em Kz`}
            action={
              qMap.consistent ? (
                <Badge tone="success">
                  <CheckCircle2 className="h-3 w-3" /> Soma dos meses = trimestre
                </Badge>
              ) : (
                <Badge tone="danger">Soma dos meses ≠ trimestre</Badge>
              )
            }
          />
          {qMap.emptyMonths.length > 0 && (
            <p className="no-print mx-5 mb-3 flex items-start gap-2 rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" /> Sem lançamentos em {qMap.emptyMonths.map(monthLabel).join(", ")} — a comparação do trimestre com o histórico está incompleta.
            </p>
          )}
          <div className="scrollbar-thin overflow-x-auto">
            <table className="print-table w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-graphite-100 bg-graphite-50/70">
                  <th className={`${th} text-left`}>Família</th>
                  {qMap.months.map((m) => (
                    <th key={m.month} className={`${th} text-right`}>
                      <button
                        type="button"
                        className="underline-offset-2 hover:underline"
                        onClick={() => {
                          setMonth(Number(m.month.slice(5, 7)));
                          setTab("mensal");
                        }}
                      >
                        {monthLabel(m.month)}
                      </button>
                    </th>
                  ))}
                  <th className={`${th} text-right`}>Trimestre</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-graphite-100">
                {qMap.families.map((f) => (
                  <tr key={f.id}>
                    <td className={td}>
                      <Link href={`/painel/despesas?familia=${f.id === UNCLASSIFIED_ID ? "__por_classificar" : f.id}&periodo=${year}-T${quarter}`} className="font-medium text-navy-900 hover:underline">
                        {f.name}
                      </Link>
                      {f.id === UNCLASSIFIED_ID && <Badge tone="gold" className="ml-1">pendente</Badge>}
                    </td>
                    {f.byMonth.map((b, i) => (
                      <td key={i} className={`${td} text-right tabular-nums`}>
                        {b.count ? formatNum2(b[measure]) : "—"}
                      </td>
                    ))}
                    <td className={`${td} text-right font-semibold tabular-nums`}>{formatNum2(f.total[measure])}</td>
                  </tr>
                ))}
                {!qMap.families.length && (
                  <tr>
                    <td colSpan={5} className="px-4 py-6 text-center text-graphite-500">
                      Sem despesas no trimestre.
                    </td>
                  </tr>
                )}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-graphite-200 font-semibold">
                  <td className={td}>TOTAL</td>
                  {qMap.byMonth.map((b, i) => (
                    <td key={i} className={`${td} text-right tabular-nums`} data-testid={`q-month-${i}`}>
                      {formatNum2(b[measure])}
                    </td>
                  ))}
                  <td className={`${td} text-right tabular-nums`} data-testid="q-total">
                    {formatNum2(qMap.total[measure])}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          <CardBody>
            <QuarterTotals byMonth={qMap.byMonth} total={qMap.total} months={qMap.months.map((m) => m.month)} />
            <SignatureBlock preparedBy={preparedBy} />
          </CardBody>
        </Card>
      )}
    </div>
  );
}

function QuarterTotals({ byMonth, total, months }: { byMonth: Totals[]; total: Totals; months: string[] }) {
  return (
    <div className="scrollbar-thin overflow-x-auto">
      <table className="print-table w-full min-w-[560px] text-xs">
        <thead>
          <tr>
            <th className={`${th} text-left`}>Colunas</th>
            {months.map((m) => (
              <th key={m} className={`${th} text-right`}>
                {monthLabel(m)}
              </th>
            ))}
            <th className={`${th} text-right`}>Trimestre</th>
          </tr>
        </thead>
        <tbody>
          {(
            [
              ["Lançamentos", "count"],
              ["Valor", "amount"],
              ["IVA", "vat"],
              ["Retenção", "withholding"],
              ["Líquido", "net"],
              ["Pago", "paid"],
            ] as const
          ).map(([l, k]) => (
            <tr key={k}>
              <td className={td}>{l}</td>
              {byMonth.map((b, i) => (
                <td key={i} className={`${td} text-right tabular-nums`}>
                  {k === "count" ? b.count : formatNum2(b[k])}
                </td>
              ))}
              <td className={`${td} text-right font-semibold tabular-nums`}>{k === "count" ? total.count : formatNum2(total[k])}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function MonthlyView({ m, preparedBy }: { m: MonthlyMap; preparedBy?: string }) {
  const session = useSession();
  const record = can(session?.role, "expenses.record");
  const title = `Mapa mensal de gastos — ${MONTH_NAMES[Number(m.month.slice(5, 7)) - 1]}/${m.month.slice(0, 4)}`;
  return (
    <>
      <Card className="print-area">
        <PrintHeader title={title} subtitle={BASIS_LABEL[m.basis]} />
        <CardHeader className="no-print" title={title} description={`${BASIS_LABEL[m.basis]} · ${m.rows.length} lançamento(s)`} />
        {(m.pendingClassification > 0 || m.pendingCompetence > 0 || m.netDiffCount > 0) && (
          <div className="no-print mx-5 mb-3 flex flex-wrap gap-2 text-xs">
            {m.pendingClassification > 0 && (
              <Link href={`/painel/despesas?periodo=${m.month}&pendencia=classificar`}>
                <Badge tone="gold">{m.pendingClassification} por classificar</Badge>
              </Link>
            )}
            {m.pendingCompetence > 0 && (
              <Link href={`/painel/despesas?pendencia=competencia`}>
                <Badge tone="warning">{m.pendingCompetence} com competência por rever</Badge>
              </Link>
            )}
            {m.netDiffCount > 0 && <Badge tone="info">{m.netDiffCount} com líquido ≠ cálculo (arredondamento a conferir)</Badge>}
          </div>
        )}
        <div className="scrollbar-thin overflow-x-auto">
          <table className="print-table w-full min-w-[1100px] text-sm" data-testid="monthly-map">
            <thead>
              <tr className="border-b border-graphite-100 bg-graphite-50/70">
                {["N.º", "Nome", "NIF", "Ref. factura", "Data da factura", "Data do pagamento", "Descrição", "Família / subfamília", "Valor", "IVA", "Retenção", m.basis === "pagamento" ? "Líquido (pago no mês)" : "Líquido (pago)"].map((h, i) => (
                  <th key={h} className={`${th} ${i >= 8 ? "text-right" : "text-left"}`}>
                    {h}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-graphite-100">
              {m.rows.map((r, i) => (
                <tr key={r.id}>
                  <td className={td}>{i + 1}</td>
                  <td className={td}>
                    {r.entity}
                    {r.supplierKind === "ocasional" && <span className="block text-[10px] text-graphite-500">outros fornecedores</span>}
                  </td>
                  <td className={td}>{r.nif ?? "S/N"}</td>
                  <td className={td}>{r.invoiceRef ?? "—"}</td>
                  <td className={td}>{r.invoiceDate ? formatDate(r.invoiceDate, { day: "2-digit", month: "2-digit", year: "numeric" }) : "—"}</td>
                  <td className={td}>
                    {r.paymentDate ? formatDate(r.paymentDate, { day: "2-digit", month: "2-digit", year: "numeric" }) : <span className="text-graphite-400">por pagar</span>}
                    {r.paidInOtherMonth && m.basis === "competencia" && <span className="block text-[10px] text-amber-700">pago noutro mês</span>}
                    {m.basis === "pagamento" && r.competence !== m.month && <span className="block text-[10px] text-amber-700">competência {monthLabel(r.competence)}</span>}
                  </td>
                  <td className={td}>
                    {r.description}
                    {r.competenceReview && <span className="block text-[10px] text-amber-700">competência por rever</span>}
                  </td>
                  <td className={td}>
                    {r.unclassified ? <Badge tone="gold">Por classificar</Badge> : r.familyName}
                    <span className="block text-[10px] text-graphite-500">{r.subfamilyName}</span>
                  </td>
                  <td className={`${td} text-right tabular-nums`}>{formatNum2(r.amount)}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.vat ? formatNum2(r.vat) : "-"}</td>
                  <td className={`${td} text-right tabular-nums`}>{r.withholding ? formatNum2(r.withholding) : "-"}</td>
                  <td className={`${td} text-right tabular-nums`}>
                    {formatNum2(m.basis === "pagamento" ? r.paid : r.net)}
                    {r.netDiff !== 0 && <span className="block text-[10px] text-amber-700">cálculo {formatNum2(r.net - r.netDiff)}</span>}
                  </td>
                </tr>
              ))}
              {!m.rows.length && (
                <tr>
                  <td colSpan={12} className="px-4 py-6 text-center text-graphite-500">
                    Sem despesas em {monthLabel(m.month)}.
                  </td>
                </tr>
              )}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-graphite-200 font-semibold">
                <td className={td} colSpan={8}>
                  TOTAL
                </td>
                <td className={`${td} text-right tabular-nums`} data-testid="m-amount">
                  {formatNum2(m.totals.amount)}
                </td>
                <td className={`${td} text-right tabular-nums`}>{formatNum2(m.totals.vat)}</td>
                <td className={`${td} text-right tabular-nums`}>{formatNum2(m.totals.withholding)}</td>
                <td className={`${td} text-right tabular-nums`} data-testid="m-net">
                  {formatNum2(m.basis === "pagamento" ? m.totals.paid : m.totals.net)}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
        <CardBody>
          <h3 className="mb-2 text-xs font-semibold tracking-wider text-graphite-500 uppercase print:text-black">Resumo por família e subfamília</h3>
          <div className="scrollbar-thin overflow-x-auto">
            <table className="print-table w-full min-w-[560px] text-sm">
              <thead>
                <tr className="border-b border-graphite-100">
                  {["Família / subfamília", "N.º", "Valor", "IVA", "Retenção", "Líquido"].map((h, i) => (
                    <th key={h} className={`${th} ${i ? "text-right" : "text-left"}`}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {m.families.map((f) => (
                  <Fragment key={f.id}>
                    <tr className="border-t border-graphite-100 font-medium text-navy-900">
                      <td className={td}>
                        <Link className="hover:underline" href={`/painel/despesas?familia=${f.id === UNCLASSIFIED_ID ? "__por_classificar" : f.id}&periodo=${m.month}`}>
                          {f.name}
                        </Link>
                      </td>
                      <td className={`${td} text-right`}>{f.count}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatNum2(f.amount)}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatNum2(f.vat)}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatNum2(f.withholding)}</td>
                      <td className={`${td} text-right tabular-nums`}>{formatNum2(f.net)}</td>
                    </tr>
                    {f.subfamilies.map((s) => (
                      <tr key={s.id} className="text-graphite-600">
                        <td className={`${td} pl-6`}>{s.name}</td>
                        <td className={`${td} text-right`}>{s.count}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatNum2(s.amount)}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatNum2(s.vat)}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatNum2(s.withholding)}</td>
                        <td className={`${td} text-right tabular-nums`}>{formatNum2(s.net)}</td>
                      </tr>
                    ))}
                  </Fragment>
                ))}
              </tbody>
            </table>
          </div>
          <SignatureBlock preparedBy={preparedBy} />
        </CardBody>
      </Card>
      {record && (
        <p className="no-print mt-3 text-xs text-graphite-500">
          Para corrigir uma linha, abra-a em <Link href={`/painel/despesas?periodo=${m.month}`} className="underline">Despesas</Link>. O mapa é sempre recalculado a partir dos lançamentos.
        </p>
      )}
    </>
  );
}
