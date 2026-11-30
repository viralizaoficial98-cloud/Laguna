"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import type { ExpenseCategory, ExpenseClass } from "@/types";
import { useDemoStore } from "@/store/demo-store";
import { useSession } from "@/hooks/use-session";
import { can } from "@/config/permissions";
import { EXPENSE_CATEGORIES } from "@/data/operations";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Button, buttonClass } from "@/components/ui/button";
import { Field, Input, Select } from "@/components/ui/field";
import { Modal } from "@/components/ui/modal";
import { Badge } from "@/components/ui/badge";
import { IconBtn } from "@/components/ui/icon-button";

/** Lista aprovada de famílias e subfamílias de despesa (a administração completa-a). */
export default function FamiliasPage() {
  const session = useSession();
  const classes = useDemoStore((s) => s.expenseClasses);
  const expenses = useDemoStore((s) => s.expenses);
  const setActive = useDemoStore((s) => s.setExpenseClassActive);
  const manage = can(session?.role, "expenses.classes");
  const [editing, setEditing] = useState<Partial<ExpenseClass> | null>(null);
  const families = useMemo(() => classes.filter((c) => !c.parentId).sort((a, b) => a.position - b.position), [classes]);
  const used = (id: string) => expenses.filter((e) => e.status !== "anulada" && (e.familyId === id || e.subfamilyId === id)).length;
  const unclassified = expenses.filter((e) => e.status !== "anulada" && !e.familyId).length;
  const toggle = (c: ExpenseClass) => {
    try {
      setActive(c.id, !c.active);
      toast.success(c.active ? "Desactivada (deixa de aparecer nos novos lançamentos)" : "Reactivada");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Erro");
    }
  };
  return (
    <>
      <PageHeader
        eyebrow="Despesas"
        title="Famílias e subfamílias"
        description="Classificação usada no lançamento, nos mapas mensal e trimestral e no dashboard. As famílias desactivadas mantêm o histórico; nada é apagado."
        actions={
          <div className="flex flex-wrap gap-2">
            {manage && (
              <Button onClick={() => setEditing({})}>
                <Plus className="h-4 w-4" /> Nova família
              </Button>
            )}
            <Link href={`/painel/despesas?familia=__por_classificar`} className={buttonClass("outline")}>
              Por classificar ({unclassified})
            </Link>
          </div>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        {families.map((f) => {
          const subs = classes.filter((c) => c.parentId === f.id).sort((a, b) => a.position - b.position);
          return (
            <Card key={f.id}>
              <CardHeader
                title={f.name}
                description={`Indicadores: ${f.legacyCategory ?? "—"} · ${used(f.id)} lançamento(s)`}
                action={
                  <div className="flex items-center gap-1">
                    {!f.active && <Badge tone="neutral">Inactiva</Badge>}
                    {manage && (
                      <>
                        <IconBtn label="Alterar" onClick={() => setEditing(f)}>
                          <Pencil className="h-4 w-4" />
                        </IconBtn>
                        <Button size="sm" variant="ghost" onClick={() => toggle(f)}>
                          {f.active ? "Desactivar" : "Reactivar"}
                        </Button>
                        <Button size="sm" variant="outline" onClick={() => setEditing({ parentId: f.id })}>
                          <Plus className="h-3.5 w-3.5" /> Subfamília
                        </Button>
                      </>
                    )}
                  </div>
                }
              />
              <ul className="divide-y divide-graphite-100 text-sm">
                {subs.map((s) => (
                  <li key={s.id} className="flex items-center justify-between gap-2 px-5 py-2">
                    <span className={s.active ? "text-navy-900" : "text-graphite-400 line-through"}>
                      {s.name} <span className="text-xs text-graphite-500">· {used(s.id)}</span>
                    </span>
                    {manage && (
                      <span className="flex gap-1">
                        <IconBtn label="Alterar" onClick={() => setEditing(s)}>
                          <Pencil className="h-4 w-4" />
                        </IconBtn>
                        <Button size="sm" variant="ghost" onClick={() => toggle(s)}>
                          {s.active ? "Desactivar" : "Reactivar"}
                        </Button>
                      </span>
                    )}
                  </li>
                ))}
                {!subs.length && <li className="px-5 py-2 text-graphite-500">Sem subfamílias.</li>}
              </ul>
            </Card>
          );
        })}
      </div>
      {editing && <ClassForm value={editing} families={families} onClose={() => setEditing(null)} />}
    </>
  );
}

function ClassForm({ value, families, onClose }: { value: Partial<ExpenseClass>; families: ExpenseClass[]; onClose: () => void }) {
  const save = useDemoStore((s) => s.saveExpenseClass);
  const [name, setName] = useState(value.name ?? "");
  const [legacy, setLegacy] = useState<ExpenseCategory>(value.legacyCategory ?? "Administração");
  const isSub = !!value.parentId;
  const parent = families.find((f) => f.id === value.parentId);
  return (
    <Modal
      open
      onClose={onClose}
      title={value.id ? "Alterar" : isSub ? `Nova subfamília de ${parent?.name}` : "Nova família"}
      footer={
        <>
          <Button variant="outline" onClick={onClose}>
            Cancelar
          </Button>
          <Button
            onClick={() => {
              try {
                save({ id: value.id, name, parentId: value.parentId, legacyCategory: isSub ? undefined : legacy });
                toast.success("Guardado");
                onClose();
              } catch (e) {
                toast.error(e instanceof Error ? e.message : "Erro");
              }
            }}
          >
            Guardar
          </Button>
        </>
      }
    >
      <div className="grid gap-3">
        <Field label="Nome" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} name="className" />
        </Field>
        {!isSub && (
          <Field label="Categoria nos indicadores existentes" hint="Mantém os totais do dashboard por categoria (manutenção, energia e água…)">
            <Select value={legacy} onChange={(e) => setLegacy(e.target.value as ExpenseCategory)}>
              {EXPENSE_CATEGORIES.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </Select>
          </Field>
        )}
      </div>
    </Modal>
  );
}
