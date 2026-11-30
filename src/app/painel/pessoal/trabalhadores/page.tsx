"use client";

import { History, Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { useApi } from "@/hooks/use-api";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { apiJson } from "@/lib/api-client";
import { formatDate, formatDateTime, includesText } from "@/lib/utils";
import { formatKz2 } from "@/lib/money";
import { MONTH_NAMES } from "@/domain/expense-maps";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { IconBtn } from "@/components/ui/icon-button";
import { SearchInput } from "@/components/ui/search-input";
import { Toolbar } from "@/components/ui/toolbar";
import { WORKER_STATUS_LABEL, type Team, type Worker } from "../types";

/** Gestão de Pessoal — lista e ficha individual dos trabalhadores (sem valores salariais). */
export default function TrabalhadoresPage() {
  const session = useSession();
  const manage = can(session?.role, "staff.manage");
  const { data: teams } = useApi<{ teams: Team[] }>("/api/staff/teams");
  const { data, error, reload } = useApi<{ workers: Worker[] }>("/api/staff/workers");
  const [q, setQ] = useState("");
  const [team, setTeam] = useState("");
  const [status, setStatus] = useState("activo");
  const [editing, setEditing] = useState<Worker | "new" | null>(null);
  const [detail, setDetail] = useState<Worker | null>(null);
  const rows = useMemo(
    () => (data?.workers ?? []).filter((w) => (!team || w.teamId === team) && (!status || w.status === status) && includesText([w.name, w.jobTitle, w.email, w.teamName], q)),
    [data, team, status, q],
  );
  return (
    <>
      <PageHeader
        eyebrow="Gestão de Pessoal"
        title="Trabalhadores"
        description="Fichas individuais por equipa (Administração, Limpeza, Segurança). Os valores salariais ficam nas folhas salariais, com acesso restrito."
        actions={
          manage && (
            <Button onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" /> Novo trabalhador
            </Button>
          )
        }
      />
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <div className="mb-4 grid grid-cols-2 gap-2 sm:flex sm:flex-wrap sm:items-end">
        <Field label="Equipa" className="sm:w-48">
          <Select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Equipa">
            <option value="">Todas</option>
            {(teams?.teams ?? []).map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado" className="sm:w-40">
          <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Estado">
            <option value="">Todos</option>
            {Object.entries(WORKER_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
      </div>
      <Card>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Nome, função, email…" className="sm:w-80" />
        </Toolbar>
        <DataTable
          rows={rows}
          rowKey={(w) => w.id}
          onRowClick={setDetail}
          pageSize={20}
          emptyTitle="Sem trabalhadores"
          columns={[
            { key: "n", header: "Nome", primary: true, cell: (w) => <span className="font-medium text-navy-900">{w.name}</span> },
            { key: "f", header: "Função", cell: (w) => w.jobTitle },
            { key: "t", header: "Equipa", cell: (w) => w.teamName },
            { key: "e", header: "Email", hideOnMobile: true, cell: (w) => w.email ?? "—" },
            { key: "s", header: "Estado", cell: (w) => <Badge tone={w.status === "activo" ? "success" : w.status === "suspenso" ? "warning" : "neutral"}>{WORKER_STATUS_LABEL[w.status]}</Badge> },
            ...(manage
              ? [
                  {
                    key: "x",
                    header: "",
                    align: "right" as const,
                    cell: (w: Worker) => (
                      <span onClick={(e) => e.stopPropagation()}>
                        <IconBtn label="Editar ficha" onClick={() => setEditing(w)}>
                          <Pencil className="h-4 w-4" />
                        </IconBtn>
                      </span>
                    ),
                  },
                ]
              : []),
          ]}
        />
      </Card>
      {editing && (
        <WorkerForm
          worker={editing === "new" ? null : editing}
          teams={teams?.teams ?? []}
          onClose={() => setEditing(null)}
          onSaved={() => {
            reload();
            setEditing(null);
          }}
        />
      )}
      {detail && <WorkerDetail worker={detail} onClose={() => setDetail(null)} />}
    </>
  );
}

function WorkerDetail({ worker, onClose }: { worker: Worker; onClose: () => void }) {
  const session = useSession();
  const { data } = useApi<{ worker: Worker; sheets?: { sheetId: string; year: number; month: number; team: string; status: string; netPay: number; grossSalary: number }[] }>(`/api/staff/workers/${worker.id}`);
  const w = data?.worker ?? worker;
  return (
    <Modal open onClose={onClose} size="lg" title={w.name} description={`${w.jobTitle} · ${w.teamName ?? ""}`}>
      <div className="space-y-4 text-sm">
        <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5">
          {(
            [
              ["Nome", w.name],
              ["Função", w.jobTitle],
              ["Email", w.email ?? "—"],
              ["Telefone", w.phone ?? "—"],
              ["Equipa", w.teamName ?? "—"],
              ["Estado", WORKER_STATUS_LABEL[w.status]],
              ["Admissão", w.startDate ? formatDate(w.startDate) : "—"],
              ["Saída", w.endDate ? formatDate(w.endDate) : "—"],
            ] as [string, string][]
          ).map(([k, v]) => (
            <div key={k} className="contents">
              <dt className="text-graphite-500">{k}</dt>
              <dd className="text-navy-900">{v}</dd>
            </div>
          ))}
        </dl>
        {w.notes && <p className="rounded-xl bg-graphite-50 p-3">{w.notes}</p>}
        {can(session?.role, "payroll.view") && data?.sheets && (
          <div>
            <p className="mb-1 text-xs font-semibold tracking-wider text-graphite-500 uppercase">Folhas salariais</p>
            <ul className="space-y-1">
              {data.sheets.map((s) => (
                <li key={s.sheetId}>
                  <Link className="text-navy-700 underline" href={`/painel/pessoal/folhas?id=${s.sheetId}`}>
                    {MONTH_NAMES[s.month - 1]}/{s.year} · {s.team}
                  </Link>{" "}
                  — líquido {formatKz2(s.netPay)}
                </li>
              ))}
              {!data.sheets.length && <li className="text-graphite-500">Ainda não consta de folhas.</li>}
            </ul>
          </div>
        )}
        <div>
          <p className="mb-1 flex items-center gap-1 text-xs font-semibold tracking-wider text-graphite-500 uppercase">
            <History className="h-3.5 w-3.5" /> Histórico
          </p>
          <ol className="space-y-1 text-xs text-graphite-600">
            {w.history.map((h, i) => (
              <li key={i}>
                {formatDateTime(h.at)} · <strong>{h.by}</strong> — {h.text}
              </li>
            ))}
          </ol>
        </div>
      </div>
    </Modal>
  );
}

function WorkerForm({ worker, teams, onClose, onSaved }: { worker: Worker | null; teams: Team[]; onClose: () => void; onSaved: () => void }) {
  const [f, setF] = useState({
    name: worker?.name ?? "",
    jobTitle: worker?.jobTitle ?? "",
    email: worker?.email ?? "",
    phone: worker?.phone ?? "",
    teamId: worker?.teamId ?? teams[0]?.id ?? "",
    status: worker?.status ?? "activo",
    startDate: worker?.startDate ?? "",
    endDate: worker?.endDate ?? "",
    notes: worker?.notes ?? "",
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    setBusy(true);
    try {
      await apiJson(worker ? `/api/staff/workers/${worker.id}` : "/api/staff/workers", { method: worker ? "PATCH" : "POST", json: { ...f, startDate: f.startDate || null, endDate: f.endDate || null } });
      toast.success(worker ? "Ficha actualizada" : "Trabalhador registado");
      onSaved();
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={worker ? "Editar ficha" : "Novo trabalhador"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button loading={busy} onClick={() => void save()}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Nome" required>
          <Input name="workerName" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} />
        </Field>
        <Field label="Função" required>
          <Input name="jobTitle" value={f.jobTitle} onChange={(e) => setF({ ...f, jobTitle: e.target.value })} />
        </Field>
        <Field label="Email">
          <Input type="email" name="email" value={f.email} onChange={(e) => setF({ ...f, email: e.target.value })} />
        </Field>
        <Field label="Telefone">
          <Input value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} />
        </Field>
        <Field label="Equipa" required>
          <Select value={f.teamId} onChange={(e) => setF({ ...f, teamId: e.target.value })} aria-label="Equipa do trabalhador">
            {teams.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Estado" required>
          <Select value={f.status} onChange={(e) => setF({ ...f, status: e.target.value as Worker["status"] })} aria-label="Estado do trabalhador">
            {Object.entries(WORKER_STATUS_LABEL).map(([k, v]) => (
              <option key={k} value={k}>
                {v}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Data de admissão">
          <Input type="date" value={f.startDate} onChange={(e) => setF({ ...f, startDate: e.target.value })} />
        </Field>
        <Field label="Data de saída">
          <Input type="date" value={f.endDate} onChange={(e) => setF({ ...f, endDate: e.target.value })} />
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea rows={2} value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} />
        </Field>
      </div>
    </Modal>
  );
}
