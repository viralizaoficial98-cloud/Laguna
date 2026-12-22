"use client";

import { CheckCircle2, Send } from "lucide-react";
import { useEffect, useMemo, useState } from "react";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { compareBlockCodes } from "@/lib/blocks";
import { formKey } from "@/lib/api-client";

const CONFIRMATION = "O seu pedido foi recebido. A administração irá verificar os seus dados e informar quando o acesso estiver disponível.";

type Errors = Partial<Record<"name" | "email" | "phone" | "block" | "number" | "relation" | "form", string>>;

/**
 * Pedido de acesso (auto-cadastro). Não dá acesso a nada: o pedido fica "Pendente" até a gestão o aprovar.
 * O cadastro de fracções só é usado para sugerir bloco e número (sem nomes, ocupação nem dívidas);
 * se a fracção não estiver cadastrada, a pessoa indica o número manualmente.
 */
export function RequestAccessForm({ onBackToLogin }: { onBackToLogin: () => void }) {
  const [fractions, setFractions] = useState<{ block: string; number: string }[]>([]);
  const [f, setF] = useState({ name: "", email: "", phone: "", block: "", number: "", relation: "", notes: "", website: "" });
  const [errors, setErrors] = useState<Errors>({});
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);
  const [key, setKey] = useState(formKey);
  const [blockCodes, setBlockCodes] = useState<string[]>([]);

  useEffect(() => {
    fetch("/api/access-requests/fractions", { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : { fractions: [] }))
      .then((d: { blocks?: string[]; fractions: { block: string; number: string }[] }) => {
        setFractions(d.fractions ?? []);
        setBlockCodes(d.blocks ?? []);
      })
      .catch(() => setFractions([]));
  }, []);

  // blocos do cadastro (activos) + blocos das fracções activas
  const blocks = useMemo(() => Array.from(new Set([...blockCodes, ...fractions.map((x) => x.block)])).sort(compareBlockCodes), [blockCodes, fractions]);
  const numbers = fractions.filter((x) => x.block === f.block).map((x) => x.number);
  const known = !f.number || numbers.includes(f.number.trim().toUpperCase());
  const set = (k: keyof typeof f, v: string) => {
    setF((cur) => ({ ...cur, [k]: v }));
    setErrors((e) => ({ ...e, [k]: undefined, form: undefined }));
  };

  const validate = (): Errors => {
    const e: Errors = {};
    if (f.name.trim().split(/\s+/).filter((p) => p.length > 1).length < 2) e.name = "Indique o nome completo (nome e apelido).";
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = "Indique um e-mail válido.";
    const digits = f.phone.replace(/\D/g, "");
    if (digits.length < 9 || digits.length > 15) e.phone = "Indique um telefone válido (9 a 15 dígitos).";
    if (!f.block) e.block = "Seleccione o bloco.";
    if (!/^[0-9A-Za-z-]{1,8}$/.test(f.number.trim())) e.number = "Indique o número da fracção (ex.: 201).";
    if (!f.relation) e.relation = "Indique o tipo de vínculo.";
    return e;
  };

  const submit = async (ev: React.FormEvent) => {
    ev.preventDefault();
    if (busy) return; // duplo clique: o pedido em curso mantém a mesma chave
    const e = validate();
    setErrors(e);
    if (Object.keys(e).length) {
      document.getElementById(`ra-${Object.keys(e)[0]}`)?.focus();
      return;
    }
    setBusy(true);
    try {
      const res = await fetch("/api/access-requests", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...f, clientKey: key }) });
      const body = (await res.json().catch(() => ({}))) as { message?: string; error?: string };
      if (res.ok) {
        setDone(true);
        setKey(formKey());
      } else setErrors({ form: body.error ?? "Não foi possível enviar o pedido. Tente novamente." });
    } catch {
      setErrors({ form: "Sem ligação ao servidor. Verifique a ligação e tente novamente." });
    } finally {
      setBusy(false);
    }
  };

  if (done)
    return (
      <div className="mt-8 space-y-5" data-testid="request-access-done">
        <p role="status" className="flex items-start gap-3 rounded-2xl border border-emerald-100 bg-emerald-50 p-4 text-sm leading-relaxed text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
          {CONFIRMATION}
        </p>
        <Button variant="outline" className="w-full" onClick={onBackToLogin}>
          Voltar a Entrar
        </Button>
      </div>
    );

  return (
    <form onSubmit={submit} noValidate className="mt-8 space-y-4" data-testid="request-access-form" aria-describedby="ra-intro">
      <p id="ra-intro" className="text-sm text-graphite-500">
        Para moradores (proprietários residentes ou inquilinos) que ainda não têm conta. A administração verifica os dados antes de disponibilizar o acesso.
      </p>
      <Field label="Nome completo" required error={errors.name} htmlFor="ra-name">
        <Input id="ra-name" autoComplete="name" value={f.name} onChange={(e) => set("name", e.target.value)} invalid={!!errors.name} aria-invalid={!!errors.name} />
      </Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="E-mail" required error={errors.email} htmlFor="ra-email">
          <Input id="ra-email" type="email" autoComplete="email" value={f.email} onChange={(e) => set("email", e.target.value)} invalid={!!errors.email} aria-invalid={!!errors.email} />
        </Field>
        <Field label="Telefone" required error={errors.phone} htmlFor="ra-phone">
          <Input id="ra-phone" type="tel" inputMode="tel" autoComplete="tel" placeholder="+244 9XX XXX XXX" value={f.phone} onChange={(e) => set("phone", e.target.value)} invalid={!!errors.phone} aria-invalid={!!errors.phone} />
        </Field>
      </div>
      <div className="grid grid-cols-2 gap-4">
        <Field label="Bloco" required error={errors.block} htmlFor="ra-block">
          <Select id="ra-block" value={f.block} onChange={(e) => set("block", e.target.value)} invalid={!!errors.block} aria-invalid={!!errors.block}>
            <option value="">Seleccione…</option>
            {blocks.map((b) => (
              <option key={b} value={b}>
                Bloco {b}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Número da fracção" required error={errors.number} htmlFor="ra-number" hint={f.block && f.number && !known ? "Fracção não encontrada no cadastro — será verificada pela gestão." : undefined}>
          <Input id="ra-number" list="ra-numbers" inputMode="numeric" placeholder="ex.: 201" value={f.number} onChange={(e) => set("number", e.target.value)} invalid={!!errors.number} aria-invalid={!!errors.number} />
          <datalist id="ra-numbers">
            {numbers.map((n) => (
              <option key={n} value={n} />
            ))}
          </datalist>
        </Field>
      </div>
      <fieldset aria-describedby={errors.relation ? "ra-relation-error" : undefined}>
        <legend className="mb-1.5 text-xs font-medium text-graphite-700">
          Tipo de vínculo<span className="ml-0.5 text-gold-600">*</span>
        </legend>
        <div className="grid gap-2 sm:grid-cols-2" id="ra-relation" tabIndex={-1}>
          {(
            [
              ["proprietario", "Proprietário residente"],
              ["inquilino", "Inquilino"],
            ] as const
          ).map(([v, l]) => (
            <label key={v} className={`flex cursor-pointer items-center gap-2 rounded-xl border px-3 py-2.5 text-sm transition ${f.relation === v ? "border-navy-400 bg-navy-50 text-navy-900" : "border-graphite-200 text-graphite-700 hover:border-graphite-300"}`}>
              <input type="radio" name="relation" value={v} checked={f.relation === v} onChange={() => set("relation", v)} className="accent-navy-800" />
              {l}
            </label>
          ))}
        </div>
        {errors.relation && (
          <p id="ra-relation-error" className="mt-1.5 text-xs text-red-600">
            {errors.relation}
          </p>
        )}
      </fieldset>
      <Field label="Observação (opcional)" htmlFor="ra-notes">
        <Textarea id="ra-notes" rows={2} maxLength={1000} value={f.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>
      {/* campo-armadilha para envios automáticos (invisível para pessoas e leitores de ecrã) */}
      <div aria-hidden="true" className="absolute -left-[9999px] h-0 w-0 overflow-hidden">
        <label>
          Website
          <input tabIndex={-1} autoComplete="off" value={f.website} onChange={(e) => setF({ ...f, website: e.target.value })} name="website" />
        </label>
      </div>
      {errors.form && (
        <p role="alert" className="rounded-xl border border-red-100 bg-red-50 px-4 py-3 text-sm text-red-700">
          {errors.form}
        </p>
      )}
      <Button type="submit" size="lg" className="w-full" loading={busy} disabled={busy}>
        {!busy && <Send className="h-4 w-4" />} Enviar pedido
      </Button>
      <p className="text-xs leading-relaxed text-graphite-500">O pedido não dá acesso imediato. Quando for aprovado, receberá uma ligação para definir a sua palavra-passe.</p>
    </form>
  );
}
