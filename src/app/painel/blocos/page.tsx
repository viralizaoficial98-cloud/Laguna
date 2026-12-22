"use client";

import { Blocks, Building2, Pencil, Plus, Power, Trash2 } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { Block } from "@/types";
import { useDemoStore } from "@/store/demo-store";
import { useBlocks } from "@/hooks/use-blocks";
import { blockId } from "@/data/management";
import { BLOCK_CODE_RE } from "@/domain/engine";
import { cn } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { DataTable } from "@/components/ui/data-table";
import { Field, Input, Textarea } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { IconBtn } from "@/components/ui/icon-button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

export default function BlocosPage() {
  const apartments = useDemoStore((s) => s.apartments);
  const saveBlock = useDemoStore((s) => s.saveBlock);
  const deleteBlock = useDemoStore((s) => s.deleteBlock);
  const { blocks } = useBlocks();
  const [editing, setEditing] = useState<Block | "new" | null>(null);
  const [deleting, setDeleting] = useState<Block | null>(null);

  const countOf = useMemo(() => {
    const m = new Map<string, { total: number; active: number }>();
    for (const a of apartments) {
      const c = m.get(a.block) ?? { total: 0, active: 0 };
      c.total += 1;
      if (a.active) c.active += 1;
      m.set(a.block, c);
    }
    return m;
  }, [apartments]);
  // fracções que referem um código sem registo no cadastro (referências históricas)
  const orphan = Array.from(countOf.keys()).filter((code) => !blocks.some((b) => b.code === code));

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

  return (
    <>
      <PageHeader
        eyebrow="Cadastros do Condomínio"
        title="Blocos"
        description="Cadastro dos blocos do condomínio. Cada fracção pertence a um bloco activo; os blocos desactivados mantêm as fracções e o histórico."
        actions={
          <Button onClick={() => setEditing("new")}>
            <Plus className="h-4 w-4" /> Novo bloco
          </Button>
        }
      />

      <div className="mb-6 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {[
          { label: "Blocos registados", value: blocks.length },
          { label: "Blocos activos", value: blocks.filter((b) => b.active).length },
          { label: "Fracções", value: apartments.length },
          { label: "Fracções activas", value: apartments.filter((a) => a.active).length },
        ].map((c) => (
          <div key={c.label} className="rounded-2xl border border-graphite-100 bg-white p-4 shadow-soft">
            <p className="text-xs text-graphite-500">{c.label}</p>
            <p className="mt-1 text-2xl font-semibold text-navy-900 tabular-nums">{c.value}</p>
          </div>
        ))}
      </div>

      {orphan.length > 0 && (
        <p className="mb-4 rounded-2xl border border-amber-200 bg-amber-50/70 px-5 py-3 text-sm text-amber-900">
          Há fracções com blocos sem registo no cadastro: {orphan.join(", ")}. Registe estes blocos com o mesmo código para os gerir aqui.
        </p>
      )}

      <Card>
        <DataTable
          rows={blocks}
          rowKey={(b) => b.id}
          emptyTitle="Ainda não há blocos registados"
          emptyDescription="Use “Novo bloco” para começar a configuração do condomínio."
          columns={[
            {
              key: "code",
              header: "Bloco",
              primary: true,
              cell: (b) => (
                <span className={cn("flex items-center gap-2.5", !b.active && "opacity-60")}>
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-navy-50 text-xs font-bold text-navy-800">{b.code}</span>
                  <span>
                    <span className="block font-semibold text-navy-900">{b.name || `Bloco ${b.code}`}</span>
                    {b.description && <span className="block max-w-md truncate text-xs text-graphite-500">{b.description}</span>}
                  </span>
                </span>
              ),
            },
            {
              key: "fractions",
              header: "Fracções",
              cell: (b) => {
                const c = countOf.get(b.code) ?? { total: 0, active: 0 };
                return (
                  <Link href={`/painel/apartamentos?bloco=${encodeURIComponent(b.code)}`} className="text-navy-800 hover:underline" data-testid={`block-count-${b.code}`}>
                    <span className="font-semibold tabular-nums">{c.total}</span>
                    {c.total !== c.active && <span className="text-xs text-graphite-500"> ({c.active} activas)</span>}
                  </Link>
                );
              },
            },
            { key: "state", header: "Estado", cell: (b) => (b.active ? <Badge tone="success">Activo</Badge> : <Badge>Desactivado</Badge>) },
            {
              key: "actions",
              header: "",
              align: "right",
              cell: (b) => (
                <div className="flex justify-end gap-1">
                  <IconBtn label="Editar" onClick={() => setEditing(b)}>
                    <Pencil className="h-4 w-4" />
                  </IconBtn>
                  <IconBtn label={b.active ? "Desactivar" : "Reactivar"} onClick={() => run(() => saveBlock({ ...b, active: !b.active }), b.active ? `Bloco ${b.code} desactivado` : `Bloco ${b.code} reactivado`)}>
                    <Power className={cn("h-4 w-4", b.active ? "" : "text-emerald-700")} />
                  </IconBtn>
                  {!(countOf.get(b.code)?.total ?? 0) && (
                    <IconBtn label="Eliminar" danger onClick={() => setDeleting(b)}>
                      <Trash2 className="h-4 w-4" />
                    </IconBtn>
                  )}
                </div>
              ),
            },
          ]}
        />
      </Card>

      <BlockForm
        key={editing === "new" ? "new" : (editing?.id ?? "closed")}
        open={editing !== null}
        block={editing === "new" ? null : editing}
        hasFractions={editing && editing !== "new" ? (countOf.get(editing.code)?.total ?? 0) > 0 : false}
        existing={blocks}
        onClose={() => setEditing(null)}
        onSave={(b, isNew) => run(() => saveBlock(b), isNew ? `Bloco ${b.code} registado` : `Bloco ${b.code} actualizado`) && setEditing(null)}
      />

      <ConfirmDialog
        open={!!deleting}
        onClose={() => setDeleting(null)}
        title={`Eliminar o Bloco ${deleting?.code ?? ""}?`}
        description="Só é possível eliminar blocos sem fracções. Blocos com fracções devem ser desactivados para preservar o histórico."
        confirmLabel="Eliminar"
        onConfirm={() => {
          if (deleting) run(() => deleteBlock(deleting.id), `Bloco ${deleting.code} eliminado`);
        }}
      />
    </>
  );
}

function BlockForm({ open, block, hasFractions, existing, onClose, onSave }: { open: boolean; block: Block | null; hasFractions: boolean; existing: Block[]; onClose: () => void; onSave: (b: Block, isNew: boolean) => void }) {
  const [code, setCode] = useState(block?.code ?? "");
  const [name, setName] = useState(block?.name ?? "");
  const [description, setDescription] = useState(block?.description ?? "");
  const [active, setActive] = useState(block?.active ?? true);
  const [error, setError] = useState<string | null>(null);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const c = code.trim().toUpperCase();
    if (!BLOCK_CODE_RE.test(c)) return setError("Use 1 a 4 letras ou algarismos (ex.: 01, 11, A). Os zeros à esquerda são mantidos.");
    const clash = existing.find((b) => b.code.toUpperCase() === c && b.id !== block?.id);
    if (clash) return setError(`Já existe um bloco com o código ${clash.code}.`);
    onSave({ id: block?.id ?? blockId(c), code: c, name: name.trim() || undefined, description: description.trim() || undefined, active }, !block);
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={block ? `Editar Bloco ${block.code}` : "Novo bloco"}
      description="O código identifica o bloco nas fracções, quotas e documentos."
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button type="submit" form="block-form">
            <Blocks className="h-4 w-4" /> Guardar
          </Button>
        </>
      }
    >
      <form id="block-form" onSubmit={submit} noValidate className="grid gap-4">
        <Field label="Código do bloco" required error={error ?? undefined} hint={hasFractions ? "O código de um bloco com fracções não pode ser alterado." : "Ex.: 01, 11 ou A. Os zeros à esquerda são mantidos."}>
          <Input
            value={code}
            onChange={(e) => {
              setCode(e.target.value);
              setError(null);
            }}
            maxLength={4}
            disabled={hasFractions}
            placeholder="11"
            invalid={!!error}
            aria-label="Código do bloco"
          />
        </Field>
        <Field label="Nome (opcional)">
          <Input value={name} onChange={(e) => setName(e.target.value)} maxLength={120} placeholder="Ex.: Bloco 11 — Torre Nascente" aria-label="Nome do bloco" />
        </Field>
        <Field label="Descrição (opcional)">
          <Textarea rows={3} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={2000} aria-label="Descrição do bloco" />
        </Field>
        <label className="flex items-center gap-2 text-sm text-graphite-700">
          <input type="checkbox" className="h-4 w-4 accent-navy-900" checked={active} onChange={(e) => setActive(e.target.checked)} /> Bloco activo (aceita novas fracções)
        </label>
        {block && hasFractions && (
          <p className="flex items-center gap-2 rounded-xl bg-graphite-50 p-3 text-xs text-graphite-600">
            <Building2 className="h-4 w-4" /> Desactivar o bloco não altera as fracções existentes nem o seu histórico.
          </p>
        )}
      </form>
    </Modal>
  );
}
