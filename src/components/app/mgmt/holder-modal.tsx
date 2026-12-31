"use client";

import { useMemo, useState } from "react";
import { toast } from "sonner";
import { apiJson } from "@/lib/api-client";
import { useApi } from "@/hooks/use-api";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { Field, Input, Textarea } from "@/components/ui/field";
import { matchesSearch } from "@/lib/utils";

export interface PartyRow {
  id: string;
  name: string;
  nif: string | null;
  email: string | null;
  phone: string | null;
  phone2: string | null;
  kind: string | null;
  address: string | null;
  notes: string | null;
  archived: boolean;
  owns: { holderId: string; apartmentId: string; label: string }[];
  rents: { holderId: string; apartmentId: string; label: string }[];
  past: { holderId: string; apartmentId: string; label: string; from: string | null; to: string | null }[];
}

export interface HolderCandidate {
  ref: string;
  kind: "titular" | "morador";
  id: string;
  name: string;
  nif: string | null;
  email: string | null;
  phone: string | null;
  residentId: string | null;
  residence: { fraction: string | null; type: string; status: string; document: string | null } | null;
  owns: string[];
  rents: string[];
  since: string | null;
}

interface Homonym {
  id: string;
  name: string;
  nif: string | null;
  email: string | null;
  phone: string | null;
}

/** Linha de detalhe que distingue homónimos: documento/NIF, contactos, fracções e residência. */
function candidateDetails(c: HolderCandidate) {
  const parts: string[] = [];
  if (c.nif) parts.push(`NIF ${c.nif}`);
  if (c.residence?.document) parts.push(`Doc. ${c.residence.document}`);
  if (c.phone) parts.push(c.phone);
  if (c.email) parts.push(c.email);
  if (c.owns.length) parts.push(`proprietário de ${c.owns.join(", ")}`);
  if (c.rents.length) parts.push(`inquilino de ${c.rents.join(", ")}`);
  if (c.residence) parts.push(`${c.residence.status === "activo" ? "reside" : "residiu"}${c.residence.fraction ? ` em ${c.residence.fraction}` : ""} (${c.residence.type === "inquilino" ? "inquilino" : "proprietário"} no cadastro)`);
  if (c.since) parts.push(`${c.kind === "titular" ? "registo de" : "morador desde"} ${c.since.split("-").reverse().join("/")}`);
  return parts.join(" · ");
}

/** Associar ou substituir o proprietário / inquilino de uma fracção (registo existente — titular ou morador — ou novo). */
export function HolderModal({ apartmentId, label, role, onClose, onSaved }: { apartmentId: string; label: string; role: "proprietario" | "inquilino"; onClose: () => void; onSaved: () => void }) {
  const { data } = useApi<{ candidates: HolderCandidate[] }>("/api/holders");
  const [mode, setMode] = useState<"existente" | "novo">("existente");
  const [q, setQ] = useState("");
  const [ref, setRef] = useState("");
  const [form, setForm] = useState({ name: "", nif: "", email: "", phone: "", phone2: "", notes: "" });
  const [homonyms, setHomonyms] = useState<Homonym[] | null>(null);
  const [confirmHomonym, setConfirmHomonym] = useState(false);
  const [from, setFrom] = useState("");
  const [busy, setBusy] = useState(false);
  const all = useMemo(() => data?.candidates ?? [], [data]);
  const matches = useMemo(
    () => all.filter((c) => matchesSearch([c.name, c.nif, c.residence?.document, c.email, c.phone, c.residence?.fraction, ...c.owns, ...c.rents], q)),
    [all, q],
  );
  const options = matches.slice(0, 60);
  const selected = all.find((c) => c.ref === ref);
  const what = role === "proprietario" ? "proprietário" : "inquilino";

  const save = async () => {
    if (mode === "existente" && !selected) return toast.error("Seleccione o registo.");
    if (mode === "novo" && form.name.trim().length < 2) return toast.error("Indique o nome.");
    setBusy(true);
    try {
      const target =
        mode === "existente" ? (selected!.kind === "morador" ? { residentId: selected!.id } : { partyId: selected!.id }) : { party: { ...form }, confirmHomonym: confirmHomonym || undefined };
      const r = await apiJson<{ status: string; createdParty?: boolean }>("/api/holders", {
        method: "POST",
        json: { op: "assign", apartmentId, role, ...target, from: from || undefined },
      });
      toast.success(
        r.status === "inalterado"
          ? "Sem alterações (já é o titular activo)."
          : `${what[0].toUpperCase() + what.slice(1)} ${r.status === "substituido" ? "substituído — anterior mantido no histórico" : "associado"}${r.createdParty && mode === "existente" ? " (registo de titular criado a partir do cadastro do morador)" : ""}.`,
      );
      onSaved();
      onClose();
    } catch (e) {
      const d = (e as { data?: { code?: string; parties?: Homonym[] } }).data;
      if (d?.code === "homonimo" && d.parties) {
        setHomonyms(d.parties);
        setConfirmHomonym(false);
      } else toast.error(e instanceof Error ? e.message : "Erro");
    } finally {
      setBusy(false);
    }
  };

  const pickHomonym = (id: string) => {
    setRef(`pty:${id}`);
    setQ("");
    setMode("existente");
    setHomonyms(null);
  };

  return (
    <Modal
      open
      onClose={onClose}
      size="lg"
      title={`${role === "proprietario" ? "Proprietário" : "Inquilino"} — fracção ${label}`}
      description="O titular anterior (se existir) fica no histórico de ocupação. Apenas o nome é obrigatório."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => void save()} loading={busy} disabled={mode === "novo" && !!homonyms && !confirmHomonym}>
            Guardar
          </Button>
        </>
      }
    >
      <div className="mb-4 flex gap-4 text-sm">
        {(["existente", "novo"] as const).map((m) => (
          <label key={m} className="flex items-center gap-2">
            <input type="radio" name="holderMode" checked={mode === m} onChange={() => setMode(m)} /> {m === "existente" ? "Registo existente" : "Novo registo"}
          </label>
        ))}
      </div>
      {mode === "existente" ? (
        <div className="space-y-3">
          <Input placeholder="Pesquisar por nome, NIF/documento, contacto ou fracção…" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Pesquisar registo" />
          <p className="text-xs text-graphite-500">
            Inclui titulares já registados e moradores do cadastro. Ao escolher um morador, é usado (ou criado) o registo de titular ligado a esse morador.
          </p>
          <div role="listbox" aria-label="Registo" className="max-h-72 divide-y divide-graphite-100 overflow-y-auto rounded-xl border border-graphite-200">
            {!data && <p className="px-3 py-3 text-sm text-graphite-500">A carregar…</p>}
            {data && options.length === 0 && <p className="px-3 py-3 text-sm text-graphite-500">Sem resultados. Use «Novo registo» se a pessoa ou entidade ainda não existe.</p>}
            {options.map((c) => (
              <button
                key={c.ref}
                type="button"
                role="option"
                aria-selected={ref === c.ref}
                data-ref={c.ref}
                onClick={() => setRef(c.ref)}
                className={`block w-full px-3 py-2 text-left text-sm hover:bg-navy-50 ${ref === c.ref ? "bg-navy-50 ring-1 ring-inset ring-navy-300" : ""}`}
              >
                <span className="flex items-center gap-2">
                  <span className="font-medium text-navy-900">{c.name}</span>
                  <span className={`rounded px-1.5 py-0.5 text-[10px] font-semibold uppercase ${c.kind === "titular" ? "bg-navy-100 text-navy-800" : "bg-emerald-50 text-emerald-800"}`}>{c.kind === "titular" ? "Titular" : "Morador"}</span>
                </span>
                <span className="block text-xs text-graphite-500">{candidateDetails(c) || "Sem outros dados registados"}</span>
              </button>
            ))}
          </div>
          {matches.length > options.length && <p className="text-xs text-graphite-500">A mostrar {options.length} de {matches.length}. Refine a pesquisa.</p>}
        </div>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nome" required className="sm:col-span-2">
            <Input
              name="partyName"
              value={form.name}
              onChange={(e) => {
                setForm({ ...form, name: e.target.value });
                setHomonyms(null);
              }}
            />
          </Field>
          <Field label="NIF" hint="Opcional">
            <Input value={form.nif} onChange={(e) => setForm({ ...form, nif: e.target.value })} />
          </Field>
          <Field label="Email" hint="Opcional">
            <Input type="email" value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          </Field>
          <Field label="Telefone" hint="Opcional">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          </Field>
          <Field label="Telefone secundário" hint="Opcional">
            <Input value={form.phone2} onChange={(e) => setForm({ ...form, phone2: e.target.value })} />
          </Field>
          <Field label="Observações" hint="Opcional" className="sm:col-span-2">
            <Textarea rows={2} value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} />
          </Field>
          {homonyms && (
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm sm:col-span-2" role="alert">
              <p className="font-medium text-amber-900">Já existe um registo com este nome. É a mesma pessoa ou entidade?</p>
              <ul className="mt-2 space-y-1">
                {homonyms.map((h) => (
                  <li key={h.id} className="flex flex-wrap items-center justify-between gap-2">
                    <span>
                      {h.name}
                      <span className="text-xs text-graphite-600"> · {[h.nif && `NIF ${h.nif}`, h.phone, h.email].filter(Boolean).join(" · ") || "sem NIF nem contactos"}</span>
                    </span>
                    <Button size="sm" variant="outline" onClick={() => pickHomonym(h.id)}>
                      Usar este registo
                    </Button>
                  </li>
                ))}
              </ul>
              <label className="mt-3 flex items-center gap-2">
                <input type="checkbox" checked={confirmHomonym} onChange={(e) => setConfirmHomonym(e.target.checked)} /> É outra pessoa ou entidade — criar um novo registo
              </label>
            </div>
          )}
        </div>
      )}
      <Field label="Desde" hint="Opcional — data de início da titularidade/arrendamento" className="mt-4 sm:w-60">
        <Input type="date" value={from} onChange={(e) => setFrom(e.target.value)} />
      </Field>
    </Modal>
  );
}
