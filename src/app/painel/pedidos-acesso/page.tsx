"use client";

import { Building2, CheckCircle2, History, Mail, RefreshCw, Save, XCircle } from "lucide-react";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { useApi } from "@/hooks/use-api";
import { useDemoStore } from "@/store/demo-store";
import { formatApt } from "@/store/demo-store";
import { formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge, type BadgeTone } from "@/components/ui/badge";
import { Tabs } from "@/components/ui/tabs";

type Status = "pendente" | "aprovado" | "rejeitado";
interface Row {
  id: string;
  name: string;
  email: string;
  block: string;
  number: string;
  relation: "proprietario" | "inquilino";
  status: Status;
  createdAt: string;
  apartmentId: string | null;
  inviteStatus: string | null;
  lastError?: string;
}
interface Detail {
  request: Row & {
    phone: string;
    notes?: string;
    reviewedBy?: string;
    reviewedAt?: string;
    rejectReason?: string;
    userId?: string;
    inviteSentAt?: string;
    inviteError?: string;
    submitted: Record<string, string>;
    history: { at: string; by: string; text: string }[];
  };
  apartment: { id: string; block: string; number: string; active: boolean; occupant: { id: string; name: string } | null; holder: { partyId: string; name: string; role: string } | null } | null;
  candidates: {
    user: { id: string; name: string; email: string; role: string; status: string; residentId: string | null } | null;
    residents: { id: string; name: string; email: string; apartmentId: string | null; status: string; isOccupant: boolean; accountEmail?: string }[];
    parties: { id: string; name: string; email: string | null; isHolder: boolean }[];
  };
}

const RELATION_LABEL = { proprietario: "Proprietário residente", inquilino: "Inquilino" } as const;
const STATUS: Record<Status, { label: string; tone: BadgeTone }> = { pendente: { label: "Pendente", tone: "gold" }, aprovado: { label: "Aprovado", tone: "success" }, rejeitado: { label: "Rejeitado", tone: "neutral" } };
const INVITE: Record<string, { label: string; tone: BadgeTone }> = {
  nao_enviado: { label: "Convite por enviar", tone: "warning" },
  enviado: { label: "Convite enviado — activação pendente", tone: "info" },
  falhou: { label: "Envio falhou — activação pendente", tone: "danger" },
  nao_configurado: { label: "E-mail por configurar — activação pendente", tone: "warning" },
  activada: { label: "Conta activada", tone: "success" },
};

/** Pedidos de acesso (auto-cadastro) — Gestor Operacional e Administrador. Permissões verificadas no servidor. */
export default function PedidosAcessoPage() {
  const [filter, setFilter] = useState<Status | "todos">("pendente");
  const { data, error, reload } = useApi<{ requests: Row[]; counts: Partial<Record<Status, number>> }>(`/api/access-requests${filter === "todos" ? "" : `?estado=${filter}`}`);
  const [openId, setOpenId] = useState<string | null>(null);
  useEffect(() => {
    // retomar um pedido (ex.: depois de criar a fracção): /painel/pedidos-acesso?id=…
    // eslint-disable-next-line react-hooks/set-state-in-effect
    setOpenId(new URLSearchParams(window.location.search).get("id"));
  }, []);
  const open = (id: string | null) => {
    setOpenId(id);
    window.history.replaceState(null, "", id ? `?id=${id}` : window.location.pathname);
    if (!id) reload();
  };
  return (
    <>
      <PageHeader eyebrow="Gestão do Condomínio" title="Pedidos de acesso" description="Pedidos submetidos em “Solicitar acesso”. Verifique os dados, associe a fracção e aprove para criar a conta de Morador e enviar o convite de activação." />
      {error && <p className="mb-4 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-800">{error}</p>}
      <Card>
        <div className="border-b border-graphite-100 p-3">
          <Tabs
            className="w-fit max-w-full"
            value={filter}
            onChange={setFilter}
            tabs={[
              { id: "pendente", label: "Pendente", count: data?.counts.pendente ?? 0 },
              { id: "aprovado", label: "Aprovado", count: data?.counts.aprovado ?? 0 },
              { id: "rejeitado", label: "Rejeitado", count: data?.counts.rejeitado ?? 0 },
              { id: "todos", label: "Todos" },
            ]}
          />
        </div>
        <DataTable
          rows={data?.requests ?? []}
          rowKey={(r) => r.id}
          onRowClick={(r) => open(r.id)}
          pageSize={20}
          emptyTitle="Sem pedidos"
          emptyDescription="Os pedidos submetidos em “Solicitar acesso” aparecem aqui."
          columns={[
            { key: "n", header: "Nome", primary: true, cell: (r) => <span className="font-medium text-navy-900">{r.name}</span> },
            { key: "b", header: "Bloco", cell: (r) => r.block },
            { key: "f", header: "Fracção", cell: (r) => (<span>{r.number}{!r.apartmentId && r.status === "pendente" && <span className="block text-[11px] text-amber-700">não cadastrada</span>}</span>) },
            { key: "v", header: "Vínculo", cell: (r) => RELATION_LABEL[r.relation] },
            { key: "d", header: "Data do pedido", hideOnMobile: true, cell: (r) => formatDateTime(r.createdAt) },
            {
              key: "s",
              header: "Estado",
              cell: (r) => (
                <span>
                  <Badge tone={STATUS[r.status].tone}>{STATUS[r.status].label}</Badge>
                  {r.status === "aprovado" && r.inviteStatus && <span className="mt-0.5 block text-[11px] text-graphite-500">{INVITE[r.inviteStatus]?.label ?? r.inviteStatus}</span>}
                  {r.status === "pendente" && r.lastError && <span className="mt-0.5 block text-[11px] text-red-700">por resolver</span>}
                </span>
              ),
            },
          ]}
        />
      </Card>
      {openId && <RequestDetail id={openId} onClose={() => open(null)} />}
    </>
  );
}

function RequestDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { data, error, reload } = useApi<Detail>(`/api/access-requests/${id}`);
  const apartments = useDemoStore((s) => s.apartments);
  const refresh = useDemoStore((s) => s.refresh);
  const [f, setF] = useState<Record<string, string> | null>(null);
  const [aptChoice, setAptChoice] = useState("");
  const [residentChoice, setResidentChoice] = useState("");
  const [partyChoice, setPartyChoice] = useState("");
  const [userConfirm, setUserConfirm] = useState(false);
  const [replaceHolder, setReplaceHolder] = useState(false);
  const [busy, setBusy] = useState(false);
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const [issue, setIssue] = useState<{ code?: string; message: string } | null>(null);
  const [manualLink, setManualLink] = useState<string | null>(null);

  useEffect(() => {
    if (!data) return;
    const r = data.request;
    /* eslint-disable react-hooks/set-state-in-effect */
    setF({ name: r.name, email: r.email, phone: r.phone, block: r.block, number: r.number, relation: r.relation, notes: r.notes ?? "" });
    setAptChoice(data.apartment?.id ?? "");
    /* eslint-enable react-hooks/set-state-in-effect */
  }, [data]);

  const activeApts = useMemo(() => apartments.filter((a) => a.active).sort((a, b) => (a.block + a.number).localeCompare(b.block + b.number)), [apartments]);
  if (error) return <Modal open onClose={onClose} title="Pedido de acesso"><p className="text-sm text-red-700">{error}</p></Modal>;
  if (!data || !f) return <Modal open onClose={onClose} title="Pedido de acesso"><p className="text-sm text-graphite-500">A carregar…</p></Modal>;
  const r = data.request;
  const pending = r.status === "pendente";
  const c = data.candidates;
  const changed = ["name", "email", "phone", "block", "number", "relation", "notes"].some((k) => (f[k] ?? "") !== String((r as unknown as Record<string, string>)[k] ?? ""));
  const createAptUrl = `/painel/apartamentos?novo=1&bloco=${encodeURIComponent(f.block)}&numero=${encodeURIComponent(f.number)}&regresso=${encodeURIComponent(`/painel/pedidos-acesso?id=${id}`)}`;

  const call = async (path: string, body: unknown, method = "POST") => {
    const res = await fetch(`/api/access-requests/${id}${path}`, { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const json = (await res.json().catch(() => ({}))) as Record<string, unknown> & { error?: string; code?: string };
    if (!res.ok) throw Object.assign(new Error(json.error ?? `Erro ${res.status}`), { code: json.code });
    return json;
  };
  const run = async (fn: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setIssue(null);
    try {
      await fn();
    } catch (e) {
      const err = e as Error & { code?: string };
      setIssue({ code: err.code, message: err.message });
      toast.error(err.message);
    } finally {
      setBusy(false);
      reload();
    }
  };
  const saveCorrections = () =>
    run(async () => {
      const r2 = await call("", { ...f, notes: f.notes || null }, "PATCH");
      toast.success((r2.changed as string[])?.length ? "Correcções guardadas (ficam no histórico)." : "Sem alterações.");
    });
  const associateApt = () =>
    run(async () => {
      await call("", { apartmentId: aptChoice || null }, "PATCH");
      toast.success("Fracção associada ao pedido.");
    });
  const approve = () =>
    run(async () => {
      if (changed) throw new Error("Guarde primeiro as correcções dos dados.");
      const r2 = await call("/approve", {
        apartmentId: aptChoice || undefined,
        relation: f.relation,
        residentChoice: residentChoice || (c.residents.length ? undefined : "novo"),
        partyChoice: partyChoice || (c.parties.length ? undefined : "novo"),
        userChoice: userConfirm && c.user ? c.user.id : undefined,
        replaceHolder,
      });
      const inv = INVITE[String(r2.inviteStatus)]?.label ?? String(r2.inviteStatus ?? "");
      toast.success(r2.already ? `Pedido já tinha sido aprovado${r2.reviewedBy ? ` por ${r2.reviewedBy}` : ""}.` : "Pedido aprovado — conta de Morador criada.", { description: inv });
      void refresh(true);
    });
  const invite = (manual = false) =>
    run(async () => {
      const r2 = await call("/invite", { manual });
      if (r2.link) setManualLink(String(r2.link));
      const label = INVITE[String(r2.inviteStatus)]?.label ?? String(r2.inviteStatus);
      if (r2.inviteStatus === "enviado") toast.success(`Convite enviado para ${r2.email}`);
      else if (r2.inviteStatus === "activada") toast.success("A conta já está activada.");
      else toast.warning(label, { description: r2.error ? String(r2.error) : undefined });
    });

  return (
    <Modal open onClose={onClose} size="xl" title={`Pedido de acesso — ${r.name}`} description={`Recebido em ${formatDateTime(r.createdAt)} · ${STATUS[r.status].label}${r.reviewedBy ? ` · tratado por ${r.reviewedBy} em ${formatDateTime(r.reviewedAt!)}` : ""}`}>
      <div className="space-y-5 text-sm" data-testid="access-request-detail">
        {issue && (
          <p role="alert" className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-amber-900" data-testid="approve-issue" data-code={issue.code}>
            {issue.message}
            {issue.code === "fraccao_inexistente" && (
              <Link href={createAptUrl} className="ml-1 font-medium underline">
                Criar a fracção e retomar
              </Link>
            )}
          </p>
        )}
        {r.lastError && pending && !issue && <p className="rounded-xl bg-red-50 px-4 py-2 text-red-800">Última tentativa de aprovação: {r.lastError}</p>}

        <Card>
          <CardHeader title="1. Dados do pedido" description={pending ? "Reveja e corrija se necessário. Os dados originais ficam preservados." : undefined} />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Nome completo"><Input name="r-name" value={f.name} disabled={!pending} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
            <Field label="E-mail" hint={f.email !== r.submitted.email ? `Original: ${r.submitted.email} — o convite vai para o e-mail aprovado` : undefined}><Input name="r-email" type="email" value={f.email} disabled={!pending} onChange={(e) => setF({ ...f, email: e.target.value })} /></Field>
            <Field label="Telefone"><Input name="r-phone" value={f.phone} disabled={!pending} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
            <Field label="Tipo de vínculo">
              <Select name="r-relation" aria-label="Tipo de vínculo" value={f.relation} disabled={!pending} onChange={(e) => setF({ ...f, relation: e.target.value })}>
                <option value="proprietario">{RELATION_LABEL.proprietario}</option>
                <option value="inquilino">{RELATION_LABEL.inquilino}</option>
              </Select>
            </Field>
            <Field label="Bloco (indicado)"><Input name="r-block" value={f.block} disabled={!pending} onChange={(e) => setF({ ...f, block: e.target.value })} /></Field>
            <Field label="Fracção (indicada)"><Input name="r-number" value={f.number} disabled={!pending} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
            <Field label="Observação" className="sm:col-span-2"><Textarea rows={2} value={f.notes} disabled={!pending} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
            {pending && (
              <div className="sm:col-span-2">
                <Button variant="outline" size="sm" onClick={() => void saveCorrections()} disabled={!changed || busy}>
                  <Save className="h-4 w-4" /> Guardar correcções
                </Button>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="2. Fracção e vínculo" />
          <CardBody className="space-y-3">
            {data.apartment ? (
              <p>
                Fracção do cadastro: <strong>Bloco {data.apartment.block} · {data.apartment.number}</strong>
                {data.apartment.occupant && <> · morador activo: {data.apartment.occupant.name}</>}
                {data.apartment.holder && <> · {data.apartment.holder.role === "proprietario" ? "proprietário" : "inquilino"} activo: {data.apartment.holder.name}</>}
              </p>
            ) : (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-amber-900" data-testid="apt-missing">
                A fracção Bloco {f.block} · {f.number} não está cadastrada.{" "}
                <Link href={createAptUrl} className={buttonClass("outline", "sm", "ml-1")}>
                  <Building2 className="h-3.5 w-3.5" /> Criar fracção e retomar este pedido
                </Link>
              </p>
            )}
            {pending && (
              <div className="flex flex-wrap items-end gap-2">
                <Field label="Associar a fracção correcta" className="w-64">
                  <Select aria-label="Fracção do cadastro" value={aptChoice} onChange={(e) => setAptChoice(e.target.value)}>
                    <option value="">— seleccione —</option>
                    {activeApts.map((a) => (
                      <option key={a.id} value={a.id}>
                        {formatApt(a)}
                      </option>
                    ))}
                  </Select>
                </Field>
                <Button variant="outline" size="sm" disabled={busy || !aptChoice || aptChoice === data.apartment?.id} onClick={() => void associateApt()}>
                  Associar
                </Button>
              </div>
            )}
          </CardBody>
        </Card>

        {pending && (c.user || c.residents.length > 0 || c.parties.length > 0 || data.apartment?.holder) && (
          <Card>
            <CardHeader title="3. Cadastro e conta existentes" description="Reaproveite apenas se confirmar que pertencem à mesma pessoa. Em caso de dúvida, contacte o requerente." />
            <CardBody className="space-y-4">
              {c.user && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="confirm-user" checked={userConfirm} onChange={(e) => setUserConfirm(e.target.checked)} className="mt-1" />
                  <span>
                    Já existe a conta <strong>{c.user.email}</strong> ({c.user.name} · {c.user.role} · {c.user.status}). Confirmo que pertence à mesma pessoa e deve ser reaproveitada.
                  </span>
                </label>
              )}
              {c.residents.length > 0 && (
                <fieldset>
                  <legend className="mb-1 text-xs font-semibold text-graphite-700">Cadastro de morador</legend>
                  {c.residents.map((x) => (
                    <label key={x.id} className="flex items-center gap-2 py-0.5">
                      <input type="radio" name="resident" value={x.id} checked={residentChoice === x.id} onChange={() => setResidentChoice(x.id)} />
                      Reaproveitar: {x.name} ({x.email || "sem e-mail"}{x.isOccupant ? " · morador activo da fracção" : ""}{x.accountEmail ? ` · conta ${x.accountEmail}` : ""})
                    </label>
                  ))}
                  <label className="flex items-center gap-2 py-0.5">
                    <input type="radio" name="resident" value="novo" checked={residentChoice === "novo"} onChange={() => setResidentChoice("novo")} />
                    Criar um registo novo (pessoa diferente)
                  </label>
                </fieldset>
              )}
              {c.parties.length > 0 && (
                <fieldset>
                  <legend className="mb-1 text-xs font-semibold text-graphite-700">Titular (proprietário / inquilino)</legend>
                  {c.parties.map((p) => (
                    <label key={p.id} className="flex items-center gap-2 py-0.5">
                      <input type="radio" name="party" value={p.id} checked={partyChoice === p.id} onChange={() => setPartyChoice(p.id)} />
                      Reaproveitar: {p.name}{p.email ? ` (${p.email})` : ""}{p.isHolder ? " · titular activo da fracção" : ""}
                    </label>
                  ))}
                  <label className="flex items-center gap-2 py-0.5">
                    <input type="radio" name="party" value="novo" checked={partyChoice === "novo"} onChange={() => setPartyChoice("novo")} />
                    Criar um titular novo
                  </label>
                </fieldset>
              )}
              {data.apartment?.holder && data.apartment.holder.role === f.relation && (
                <label className="flex items-start gap-2">
                  <input type="checkbox" name="replace-holder" checked={replaceHolder} onChange={(e) => setReplaceHolder(e.target.checked)} className="mt-1" />
                  <span>Se a pessoa for outra, substituir o {f.relation === "proprietario" ? "proprietário" : "inquilino"} activo ({data.apartment.holder.name}) — o anterior fica no histórico.</span>
                </label>
              )}
            </CardBody>
          </Card>
        )}

        {pending ? (
          <div className="flex flex-wrap gap-2">
            <Button onClick={() => void approve()} loading={busy} disabled={busy}>
              <CheckCircle2 className="h-4 w-4" /> Aprovar e criar a conta
            </Button>
            <Button variant="outline" onClick={() => setRejecting(true)} disabled={busy}>
              <XCircle className="h-4 w-4" /> Rejeitar
            </Button>
          </div>
        ) : r.status === "aprovado" ? (
          <Card>
            <CardHeader title="Activação da conta" description={`Convite para ${r.email} — ligação de utilização única, válida 72 h`} />
            <CardBody className="space-y-3">
              <p data-testid="invite-status">
                <Badge tone={INVITE[r.inviteStatus ?? ""]?.tone ?? "neutral"}>{INVITE[r.inviteStatus ?? ""]?.label ?? r.inviteStatus ?? "—"}</Badge>
                {r.inviteSentAt && <span className="ml-2 text-xs text-graphite-500">último envio {formatDateTime(r.inviteSentAt)}</span>}
                {r.inviteError && <span className="mt-1 block text-xs text-red-700">{r.inviteError}</span>}
              </p>
              {r.inviteStatus !== "activada" && (
                <div className="flex flex-wrap gap-2">
                  <Button size="sm" onClick={() => void invite(false)} disabled={busy}>
                    <Mail className="h-4 w-4" /> Reenviar convite
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => void invite(true)} disabled={busy}>
                    <RefreshCw className="h-4 w-4" /> Gerar ligação para entrega presencial
                  </Button>
                </div>
              )}
              {manualLink && (
                <p className="rounded-xl bg-graphite-50 p-3 text-xs break-all" data-testid="manual-link">
                  Entregue esta ligação apenas ao titular (utilização única): <span className="font-mono">{manualLink}</span>
                </p>
              )}
            </CardBody>
          </Card>
        ) : (
          <p className="rounded-xl bg-graphite-50 p-3">Rejeitado{r.rejectReason ? `: ${r.rejectReason}` : ""}.</p>
        )}

        <details className="text-xs text-graphite-600">
          <summary className="flex cursor-pointer items-center gap-1">
            <History className="h-3.5 w-3.5" /> Histórico
          </summary>
          <ol className="mt-2 space-y-1">
            {r.history.map((h, i) => (
              <li key={i}>
                {formatDateTime(h.at)} · <strong>{h.by}</strong> — {h.text}
              </li>
            ))}
          </ol>
        </details>
      </div>
      <Modal
        open={rejecting}
        onClose={() => setRejecting(false)}
        title="Rejeitar pedido"
        footer={
          <>
            <Button variant="outline" onClick={() => setRejecting(false)}>
              Cancelar
            </Button>
            <Button
              variant="danger"
              disabled={reason.trim().length < 3 || busy}
              onClick={() =>
                void run(async () => {
                  await call("/reject", { reason });
                  toast.success("Pedido rejeitado.");
                  setRejecting(false);
                })
              }
            >
              Rejeitar
            </Button>
          </>
        }
      >
        <Field label="Motivo" required hint="Fica registado no histórico do pedido.">
          <Textarea name="reject-reason" rows={3} value={reason} onChange={(e) => setReason(e.target.value)} />
        </Field>
      </Modal>
    </Modal>
  );
}
