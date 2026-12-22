"use client";

import { zodResolver } from "@hookform/resolvers/zod";
import { Blocks, Building2, Eye, Info, Link2, Pencil, Plus, Power, Trash2 } from "lucide-react";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useForm } from "react-hook-form";
import { toast } from "sonner";
import { z } from "zod";
import type { Apartment } from "@/types";
import { useDemoStore, formatApt } from "@/store/demo-store";
import { TYPOLOGIES, aptId, blockId } from "@/data/management";
import { cn, includesText } from "@/lib/utils";
import { useBlocks } from "@/hooks/use-blocks";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { apiJson } from "@/lib/api-client";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { SearchInput } from "@/components/ui/search-input";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { StatusBadge } from "@/components/ui/status-badge";
import { Badge } from "@/components/ui/badge";
import { Toolbar } from "@/components/ui/toolbar";
import { DemoDataNote } from "@/components/ui/demo-badge";
import { IconBtn } from "@/components/ui/icon-button";

const schema = z.object({
  block: z.string().min(1, "Seleccione o bloco."),
  number: z
    .string()
    .trim()
    .regex(/^[0-9A-Za-z-]{1,8}$/, "Use 1 a 8 letras ou algarismos (ex.: 201)."),
  typology: z.enum(["T2", "Duplex"]),
  floor: z.coerce.number<number>().int().min(-5, "Piso inválido.").max(200, "Piso inválido."),
  status: z.enum(["ocupado", "disponivel", "manutencao"]),
  active: z.boolean(),
  provisional: z.boolean(),
  ownerName: z.string(),
  residentId: z.string().optional(),
  notes: z.string().optional(),
});
type FormData = z.infer<typeof schema>;

export default function ApartamentosPage() {
  const params = useSearchParams();
  const router = useRouter();
  const apartments = useDemoStore((s) => s.apartments);
  const residents = useDemoStore((s) => s.residents);
  const saveApartment = useDemoStore((s) => s.saveApartment);
  const deleteApartment = useDemoStore((s) => s.deleteApartment);

  const [q, setQ] = useState(params.get("q") ?? "");
  const [block, setBlock] = useState(params.get("novo") === "1" ? "" : (params.get("bloco") ?? ""));
  const [typology, setTypology] = useState("");
  const [status, setStatus] = useState("");
  // ligação de "Pedidos de acesso": ?novo=1&bloco=03&numero=402&regresso=/painel/pedidos-acesso?id=…
  const prefill = params.get("novo") === "1" ? { block: params.get("bloco") ?? undefined, number: params.get("numero") ?? undefined } : undefined;
  const returnTo = params.get("regresso")?.startsWith("/painel/") ? params.get("regresso")! : null;
  const [editing, setEditing] = useState<Apartment | "new" | null>(prefill ? "new" : null);
  const [viewing, setViewing] = useState<Apartment | null>(null);
  // desactivar / eliminar: mostra primeiro os registos associados à fracção
  const [linking, setLinking] = useState<{ apt: Apartment; mode: "desactivar" | "eliminar" } | null>(null);
  const session = useSession();
  const canBlocks = can(session?.role, "blocks.manage");
  const { codes: blocks } = useBlocks();
  const resName = (id?: string) => residents.find((r) => r.id === id)?.name;

  const rows = useMemo(
    () =>
      apartments
        .filter((a) => !block || a.block === block)
        .filter((a) => !typology || a.typology === typology)
        .filter((a) => (status === "inactivo" ? !a.active : status ? a.active && a.status === status : true))
        .filter((a) => includesText([formatApt(a), `${a.block}-${a.number}`, `${a.block}${a.number}`, a.number, a.ownerName, resName(a.residentId)], q))
        .sort((a, b) => (a.block + a.number).localeCompare(b.block + b.number)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [apartments, residents, block, typology, status, q],
  );

  const active = apartments.filter((a) => a.active);
  const counts = {
    ocupado: active.filter((a) => a.status === "ocupado").length,
    disponivel: active.filter((a) => a.status === "disponivel").length,
    manutencao: active.filter((a) => a.status === "manutencao").length,
    inactivo: apartments.length - active.length,
  };
  const provisional = apartments.filter((a) => a.provisional).length;

  const run = (fn: () => void, ok: string) => {
    try {
      fn();
      toast.success(ok);
      return true;
    } catch (e) {
      toast.error((e as Error).message);
      return false;
    }
  };
  const toggleActive = (a: Apartment) => {
    if (a.active) setLinking({ apt: a, mode: "desactivar" });
    else run(() => saveApartment({ ...a, active: true }), `${formatApt(a)} reactivado`);
  };

  return (
    <>
      <PageHeader
        eyebrow="Cadastros do Condomínio"
        title="Fracções / apartamentos"
        description="Cadastro das fracções por bloco: numeração, piso, tipologia e estado. Os blocos vêm do cadastro de blocos."
        actions={
          <div className="flex flex-wrap gap-2">
            {canBlocks && (
              <Link href="/painel/blocos" className={buttonClass("outline")}>
                <Blocks className="h-4 w-4" /> Blocos
              </Link>
            )}
            <Button onClick={() => setEditing("new")}>
              <Plus className="h-4 w-4" /> Novo apartamento
            </Button>
          </div>
        }
      />

      {provisional > 0 && (
        <div className="mb-6 flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-4 text-sm text-amber-900">
          <Info className="mt-0.5 h-5 w-5 shrink-0" />
          <p>
            <strong>Cadastro provisório:</strong> {provisional} fracções aguardam validação — corrija a numeração, o piso ou a tipologia (T2 ou
            Duplex) se a distribuição real for diferente. A quota é calculada pela tipologia.
          </p>
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-5">
        {[
          { label: "Fracções activas", value: active.length, s: "" },
          { label: "Ocupadas", value: counts.ocupado, s: "ocupado" },
          { label: "Disponíveis", value: counts.disponivel, s: "disponivel" },
          { label: "Em manutenção", value: counts.manutencao, s: "manutencao" },
          { label: "Desactivadas", value: counts.inactivo, s: "inactivo" },
        ].map((c) => (
          <button
            key={c.label}
            onClick={() => setStatus(c.s)}
            className={cn("rounded-2xl border bg-white p-4 text-left shadow-soft transition hover:-translate-y-0.5", status === c.s ? "border-navy-900 ring-2 ring-navy-100" : "border-graphite-100")}
          >
            <p className="text-xs text-graphite-500">{c.label}</p>
            <p className="mt-1 text-2xl font-semibold text-navy-900 tabular-nums">{c.value}</p>
          </button>
        ))}
      </div>
      <div className="-mt-3 mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3">
        {(["T2", "Duplex"] as const).map((t) => (
          <button
            key={t}
            onClick={() => setTypology(typology === t ? "" : t)}
            className={cn("flex items-center justify-between rounded-2xl border bg-white px-4 py-3 text-left shadow-soft", typology === t ? "border-navy-900 ring-2 ring-navy-100" : "border-graphite-100")}
          >
            <span>
              <span className="block text-xs text-graphite-500">{t === "Duplex" ? "Duplex (3 quartos)" : "T2"}</span>
              <span className="block text-xl font-semibold text-navy-900 tabular-nums">{active.filter((a) => a.typology === t).length}</span>
            </span>
            <Badge tone={t === "Duplex" ? "gold" : "navy"}>{t}</Badge>
          </button>
        ))}
        <div className="col-span-2 rounded-2xl border border-graphite-100 bg-white px-4 py-3 text-xs text-graphite-600 shadow-soft sm:col-span-1">
          <span className="block text-graphite-500">Blocos</span>
          <span className="text-xl font-semibold text-navy-900">{new Set(active.map((a) => a.block)).size}</span> · {active.length} apartamentos
        </div>
      </div>

      <Card>
        <Toolbar>
          <SearchInput value={q} onChange={setQ} placeholder="Pesquisar por apartamento, proprietário ou morador…" className="sm:w-80" />
          <div className="grid grid-cols-3 gap-2 sm:flex">
            <Select value={block} onChange={(e) => setBlock(e.target.value)} aria-label="Filtrar por bloco" className="sm:w-36">
              <option value="">Todos os blocos</option>
              {blocks.map((b) => (
                <option key={b} value={b}>
                  Bloco {b}
                </option>
              ))}
            </Select>
            <Select value={typology} onChange={(e) => setTypology(e.target.value)} aria-label="Filtrar por tipologia" className="sm:w-40">
              <option value="">Tipologias</option>
              {TYPOLOGIES.map((t) => (
                <option key={t}>{t}</option>
              ))}
            </Select>
            <Select value={status} onChange={(e) => setStatus(e.target.value)} aria-label="Filtrar por estado" className="sm:w-40">
              <option value="">Estados</option>
              <option value="ocupado">Ocupado</option>
              <option value="disponivel">Disponível</option>
              <option value="manutencao">Manutenção</option>
              <option value="inactivo">Desactivado</option>
            </Select>
          </div>
          <DemoDataNote className="sm:ml-auto">Ocupação e moradores fictícios</DemoDataNote>
        </Toolbar>
        <DataTable
          rows={rows}
          rowKey={(r) => r.id}
          onRowClick={setViewing}
          columns={[
            {
              key: "apt",
              header: "Apartamento",
              primary: true,
              cell: (a) => (
                <span className={cn("flex items-center gap-2.5", !a.active && "opacity-50")}>
                  <span className="flex h-9 w-9 flex-col items-center justify-center rounded-xl bg-navy-50 leading-none text-navy-800">
                    <span className="text-[8px] font-semibold uppercase">Bl.</span>
                    <span className="text-xs font-bold">{a.block}</span>
                  </span>
                  <span>
                    <span className="block font-semibold text-navy-900">{a.number}</span>
                    <span className="block text-xs text-graphite-500">
                      Bloco {a.block} · {a.floor}.º piso
                    </span>
                  </span>
                </span>
              ),
            },
            { key: "typology", header: "Tipologia", cell: (a) => <Badge tone={a.typology === "Duplex" ? "gold" : "navy"}>{a.typology}</Badge> },
            { key: "owner", header: "Proprietário", cell: (a) => a.ownerName || <span className="text-graphite-400">—</span> },
            { key: "resident", header: "Morador", cell: (a) => resName(a.residentId) ?? <span className="text-graphite-400">—</span>, hideOnMobile: true },
            {
              key: "status",
              header: "Estado",
              cell: (a) => (
                <span className="flex flex-wrap gap-1">
                  {a.active ? <StatusBadge status={a.status} /> : <Badge>Desactivado</Badge>}
                  {a.provisional && <Badge tone="warning">Provisório</Badge>}
                </span>
              ),
            },
            {
              key: "actions",
              header: "",
              align: "right",
              cell: (a) => (
                <div className="flex justify-end gap-1" onClick={(e) => e.stopPropagation()}>
                  <IconBtn label="Ver detalhes" onClick={() => setViewing(a)}>
                    <Eye className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label="Editar" onClick={() => setEditing(a)}>
                    <Pencil className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label={a.active ? "Desactivar" : "Reactivar"} onClick={() => toggleActive(a)}>
                    <Power className={cn("h-4 w-4", a.active ? "" : "text-emerald-700")} />
                  </IconBtn>
                  <IconBtn label="Eliminar" danger onClick={() => setLinking({ apt: a, mode: "eliminar" })}>
                    <Trash2 className="h-4 w-4" />
                  </IconBtn>
                </div>
              ),
            },
          ]}
        />
      </Card>

      <ApartmentForm
        key={editing === "new" ? "new" : editing?.id ?? "closed"}
        open={editing !== null}
        apartment={editing === "new" ? null : editing}
        initial={editing === "new" ? prefill : undefined}
        onClose={() => setEditing(null)}
        onSave={async (apt) => {
          const exists = apartments.some((a) => a.id === apt.id);
          try {
            saveApartment(apt);
          } catch (e) {
            toast.error((e as Error).message);
            return;
          }
          toast.success(exists ? "Apartamento actualizado" : "Apartamento adicionado", { description: formatApt(apt) });
          setEditing(null);
          if (returnTo && !exists) {
            // espera a confirmação do servidor antes de retomar o pedido de acesso
            const t0 = Date.now();
            while (useDemoStore.getState().pending > 0 && Date.now() - t0 < 15_000) await new Promise((r) => setTimeout(r, 120));
            if (useDemoStore.getState().apartments.some((a) => a.id === apt.id)) router.push(returnTo);
          }
        }}
      />

      <Modal
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? formatApt(viewing) : ""}
        description="Detalhes da fracção"
        footer={
          viewing && (
            <Button
              onClick={() => {
                setEditing(viewing);
                setViewing(null);
              }}
            >
              <Pencil className="h-4 w-4" /> Editar
            </Button>
          )
        }
      >
        {viewing && (
          <dl className="grid grid-cols-2 gap-4 text-sm">
            {[
              ["Bloco", viewing.block],
              ["Número", viewing.number],
              ["Piso", `${viewing.floor}.º`],
              ["Tipologia", viewing.typology === "Duplex" ? "Duplex (3 quartos, sala, varanda)" : "T2"],
              ["Estado", viewing.active ? <StatusBadge key="s" status={viewing.status} /> : "Desactivado"],
              ["Cadastro", viewing.provisional ? "Provisório (por validar)" : "Validado"],
              ["Proprietário", viewing.ownerName || "—"],
              ["Morador associado", resName(viewing.residentId) ?? "—"],
            ].map(([k, v]) => (
              <div key={String(k)} className="rounded-xl bg-graphite-50 p-3">
                <dt className="text-xs text-graphite-500">{k}</dt>
                <dd className="mt-0.5 font-medium text-navy-900">{v}</dd>
              </div>
            ))}
            <div className="col-span-2 rounded-xl bg-graphite-50 p-3">
              <dt className="text-xs text-graphite-500">Observações</dt>
              <dd className="mt-0.5 text-graphite-700">{viewing.notes || "Sem observações."}</dd>
            </div>
          </dl>
        )}
      </Modal>

      <LinksDialog
        key={linking ? `${linking.apt.id}:${linking.mode}` : "closed"}
        target={linking}
        onClose={() => setLinking(null)}
        onDeactivate={(a) => run(() => saveApartment({ ...a, active: false }), `${formatApt(a)} desactivado — histórico preservado`) && setLinking(null)}
        onDelete={(a) => run(() => deleteApartment(a.id), `${formatApt(a)} eliminado`) && setLinking(null)}
      />
    </>
  );
}

function ApartmentForm({ open, apartment, initial, onClose, onSave }: { open: boolean; apartment: Apartment | null; initial?: { block?: string; number?: string }; onClose: () => void; onSave: (a: Apartment) => void }) {
  const residents = useDemoStore((s) => s.residents);
  const apartments = useDemoStore((s) => s.apartments);
  const saveBlock = useDemoStore((s) => s.saveBlock);
  const { blocks, activeCodes } = useBlocks();
  const session = useSession();
  const canLink = can(session?.role, "residents.manage");
  const canBlocks = can(session?.role, "blocks.manage");
  const wanted = initial?.block?.trim().toUpperCase();
  const wantedBlock = wanted ? blocks.find((b) => b.code === wanted) : undefined;
  // fracções novas: só blocos activos · consulta/edição: mantém o bloco histórico visível
  const options = apartment && !activeCodes.includes(apartment.block) ? [...activeCodes, apartment.block] : activeCodes;
  const {
    register,
    handleSubmit,
    setError,
    setValue,
    formState: { errors },
  } = useForm<FormData>({
    resolver: zodResolver(schema),
    defaultValues: apartment
      ? { ...apartment, residentId: apartment.residentId ?? "", notes: apartment.notes ?? "" }
      : { block: wanted && activeCodes.includes(wanted) ? wanted : "", number: initial?.number ?? "", typology: "T2", floor: Math.max(1, Number((initial?.number ?? "1")[0]) || 1), status: "disponivel", active: true, provisional: false, ownerName: "", residentId: "", notes: "" },
  });
  // o bloco pedido passa a existir (registado aqui ou noutro separador): selecciona-o
  useEffect(() => {
    if (!apartment && wanted && activeCodes.includes(wanted)) setValue("block", wanted);
  }, [apartment, wanted, activeCodes, setValue]);

  const registerWanted = () => {
    if (!wanted) return;
    try {
      if (wantedBlock) saveBlock({ ...wantedBlock, active: true });
      else saveBlock({ id: blockId(wanted), code: wanted, name: `Bloco ${wanted}`, active: true });
      toast.success(`Bloco ${wanted} ${wantedBlock ? "reactivado" : "registado"}`);
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const submit = (d: FormData) => {
    const number = d.number.trim().toUpperCase();
    const duplicate = apartments.some((a) => a.block === d.block && a.number === number && a.id !== apartment?.id);
    if (duplicate) {
      setError("number", { message: `Já existe o apartamento ${number} no Bloco ${d.block}.` });
      return;
    }
    if (!apartment && !activeCodes.includes(d.block)) {
      setError("block", { message: "Seleccione um bloco activo." });
      return;
    }
    const id = apartment?.id ?? aptId(d.block, number);
    onSave({
      id,
      block: d.block,
      number,
      floor: d.floor,
      typology: d.typology,
      status: d.status,
      active: d.active,
      provisional: d.provisional,
      ownerName: d.ownerName,
      residentId: d.residentId || undefined,
      notes: d.notes || undefined,
    });
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      size="lg"
      title={apartment ? `Editar ${formatApt(apartment)}` : "Novo apartamento"}
      description="As alterações são guardadas na base de dados."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="apt-form">
            <Building2 className="h-4 w-4" /> Guardar
          </Button>
        </>
      }
    >
      {!apartment && wanted && !activeCodes.includes(wanted) && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900" data-testid="block-missing">
          <Info className="h-5 w-5 shrink-0" />
          <p className="flex-1">
            O Bloco {wanted} {wantedBlock ? "está desactivado" : "ainda não está registado"} no cadastro de blocos.
          </p>
          {canBlocks ? (
            <Button size="sm" variant="outline" onClick={registerWanted}>
              <Blocks className="h-4 w-4" /> {wantedBlock ? `Reactivar Bloco ${wanted}` : `Registar Bloco ${wanted}`}
            </Button>
          ) : (
            <span className="text-xs">Peça o registo do bloco a quem gere o cadastro.</span>
          )}
        </div>
      )}
      <form id="apt-form" onSubmit={handleSubmit(submit)} noValidate className="grid gap-4 sm:grid-cols-2">
        <Field label="Bloco" required error={errors.block?.message} hint={apartment ? undefined : "Apenas blocos activos do cadastro."}>
          <Select {...register("block")} invalid={!!errors.block}>
            <option value="">— Seleccione —</option>
            {options.map((b) => (
              <option key={b} value={b}>
                Bloco {b}
                {activeCodes.includes(b) ? "" : " (desactivado)"}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Número do apartamento" required error={errors.number?.message} hint="Ex.: 101, 102, 201…">
          <Input {...register("number")} placeholder="201" invalid={!!errors.number} />
        </Field>
        <Field label="Tipologia" hint="T2 = 300 000 Kz · Duplex = 600 000 Kz por trimestre (aplica-se às próximas quotas)">
          <Select {...register("typology")}>
            {TYPOLOGIES.map((t) => (
              <option key={t}>{t}</option>
            ))}
          </Select>
        </Field>
        <Field label="Piso" required error={errors.floor?.message}>
          <Input type="number" {...register("floor")} invalid={!!errors.floor} />
        </Field>
        <Field label="Estado de ocupação" required>
          <Select {...register("status")}>
            <option value="ocupado">Ocupado</option>
            <option value="disponivel">Disponível</option>
            <option value="manutencao">Manutenção</option>
          </Select>
        </Field>
        <Field label="Proprietário">
          <Input {...register("ownerName")} />
        </Field>
        <Field
          label="Morador associado"
          className="sm:col-span-2"
          hint={canLink ? undefined : "A associação de moradores é feita em Pedidos de acesso ou em Moradores, pelos perfis autorizados."}
        >
          <Select {...register("residentId")} disabled={!canLink}>
            <option value="">— Sem morador associado —</option>
            {residents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Observações" className="sm:col-span-2">
          <Textarea rows={2} {...register("notes")} />
        </Field>
        <label className="flex items-center gap-2 text-sm text-graphite-700">
          <input type="checkbox" className="h-4 w-4 accent-navy-900" {...register("active")} /> Fracção activa (existente)
        </label>
        <label className="flex items-center gap-2 text-sm text-graphite-700">
          <input type="checkbox" className="h-4 w-4 accent-navy-900" {...register("provisional")} /> Cadastro provisório (por validar)
        </label>
      </form>
    </Modal>
  );
}

interface LinkReport {
  apartment: { id: string; block: string; number: string; active: boolean };
  links: Record<string, number> & { total: number; summary: string; deletable: boolean };
}

const LINK_ROWS: [string, string][] = [
  ["residents", "Moradores associados"],
  ["occupancies", "Ocupações (histórico)"],
  ["holders", "Titularidades (proprietários/inquilinos)"],
  ["accessRequests", "Pedidos de acesso"],
  ["quotas", "Quotas"],
  ["payments", "Pagamentos"],
  ["receipts", "Recibos"],
  ["charges", "Encargos"],
  ["reservations", "Reservas"],
  ["moveOuts", "Desocupações"],
  ["visits", "Visitas"],
  ["declarations", "Declarações"],
  ["files", "Ficheiros"],
];

/** Mostra os registos associados à fracção antes de a desactivar ou eliminar. */
function LinksDialog({ target, onClose, onDeactivate, onDelete }: { target: { apt: Apartment; mode: "desactivar" | "eliminar" } | null; onClose: () => void; onDeactivate: (a: Apartment) => void; onDelete: (a: Apartment) => void }) {
  const [data, setData] = useState<LinkReport | null>(null);
  const [error, setError] = useState<string | null>(null);
  const id = target?.apt.id;
  useEffect(() => {
    if (!id) return;
    let alive = true;
    apiJson<LinkReport>(`/api/apartments/${encodeURIComponent(id)}/links`)
      .then((r) => alive && setData(r))
      .catch((e) => alive && setError((e as Error).message));
    return () => {
      alive = false;
    };
  }, [id]);
  if (!target) return null;
  const { apt, mode } = target;
  const l = data?.links;
  const rows = l ? LINK_ROWS.filter(([k]) => (l[k] ?? 0) > 0) : [];
  return (
    <Modal
      open
      onClose={onClose}
      title={`${mode === "eliminar" ? "Eliminar" : "Desactivar"} ${formatApt(apt)}?`}
      description="Registos associados a esta fracção"
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          {apt.active && (
            <Button variant={mode === "desactivar" ? "primary" : "outline"} disabled={!data} onClick={() => onDeactivate(apt)}>
              <Power className="h-4 w-4" /> Desactivar
            </Button>
          )}
          {mode === "eliminar" && (
            <Button variant="danger" disabled={!l?.deletable} onClick={() => onDelete(apt)}>
              <Trash2 className="h-4 w-4" /> Eliminar
            </Button>
          )}
        </>
      }
    >
      <div data-testid="apartment-links" className="space-y-3 text-sm">
        {error && <p className="text-red-700">{error}</p>}
        {!data && !error && <p className="text-graphite-500">A verificar os registos associados…</p>}
        {l && rows.length === 0 && <p className="rounded-xl bg-emerald-50 p-3 text-emerald-900">Sem registos associados: a fracção pode ser eliminada.</p>}
        {l && rows.length > 0 && (
          <>
            <ul className="divide-y divide-graphite-100 rounded-xl border border-graphite-100">
              {rows.map(([k, label]) => (
                <li key={k} className="flex items-center justify-between px-3 py-2">
                  <span className="flex items-center gap-2 text-graphite-700">
                    <Link2 className="h-3.5 w-3.5 text-graphite-400" /> {label}
                  </span>
                  <span className="font-semibold text-navy-900 tabular-nums">{l[k]}</span>
                </li>
              ))}
            </ul>
            <p className="rounded-xl bg-amber-50 p-3 text-amber-900">
              {mode === "eliminar" ? "Esta fracção tem histórico e não pode ser eliminada. " : ""}A desactivação mantém todos estes registos e vínculos (quotas,
              pagamentos, recibos, titulares, moradores e pedidos) — a fracção deixa apenas de aceitar novos registos.
            </p>
          </>
        )}
      </div>
    </Modal>
  );
}
