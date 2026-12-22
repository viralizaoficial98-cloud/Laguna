"use client";

import { ArrowDown, ArrowUp, ChevronDown, Eye, EyeOff, History, ImagePlus, Plus, RotateCcw, Save, Send, Trash2, Undo2 } from "lucide-react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { toast } from "sonner";
import { normalizeContent, pageDef, type FieldDef, type PageContent, type SectionDef, type SiteImageValue, type SitePageKey } from "@/config/site-content";
import { cn, formatDateTime } from "@/lib/utils";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, Input, Select, Textarea } from "@/components/ui/field";
import { Badge } from "@/components/ui/badge";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

interface EditData {
  key: SitePageKey;
  content: PageContent;
  hasDraft: boolean;
  draftVersion: number;
  draftAt: string | null;
  draftBy: string | null;
  publishedVersion: number;
  publishedAt: string | null;
  publishedBy: string | null;
  canPublish: boolean;
  history: { id: string; action: string; version: number; by: string; at: string }[];
}

type Obj = Record<string, unknown>;

async function call<T>(url: string, init?: RequestInit & { json?: unknown }): Promise<T> {
  const { json, ...rest } = init ?? {};
  const res = await fetch(url, { ...rest, cache: "no-store", headers: json !== undefined ? { "Content-Type": "application/json" } : undefined, body: json !== undefined ? JSON.stringify(json) : rest.body });
  const data = (await res.json().catch(() => ({}))) as { error?: string; errors?: string[] };
  if (!res.ok) {
    const err = new Error(data.error ?? `Erro ${res.status}`) as Error & { errors?: string[] };
    err.errors = data.errors;
    throw err;
  }
  return data as T;
}

const ACTION_LABEL: Record<string, string> = { rascunho: "Rascunho gravado", publicado: "Publicado", descartado: "Rascunho descartado" };

export default function SiteEditorPage() {
  const { pagina } = useParams<{ pagina: string }>();
  const def = pageDef(pagina);
  const [data, setData] = useState<EditData | null>(null);
  const [content, setContent] = useState<PageContent | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"save" | "publish" | "discard" | "preview" | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [confirm, setConfirm] = useState<"publish" | "discard" | null>(null);

  const load = useCallback(async () => {
    try {
      const d = await call<EditData>(`/api/site/pages/${pagina}`);
      setData(d);
      setContent(d.content);
      setDirty(false);
      setErrors([]);
    } catch (e) {
      setLoadError((e as Error).message);
    }
  }, [pagina]);
  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- carregamento inicial a partir da API
    void load();
  }, [load]);

  // aviso ao sair com alterações por gravar
  useEffect(() => {
    if (!dirty) return;
    const h = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", h);
    return () => window.removeEventListener("beforeunload", h);
  }, [dirty]);

  if (!def) return <p className="text-sm text-graphite-500">Página desconhecida.</p>;
  if (loadError) return <p className="rounded-xl bg-red-50 p-4 text-sm text-red-800">{loadError}</p>;
  if (!data || !content) return <p className="text-sm text-graphite-500">A carregar o conteúdo…</p>;

  const update = (sec: string, next: Obj) => {
    setContent({ ...content, [sec]: next as PageContent[string] });
    setDirty(true);
  };

  const save = async (): Promise<boolean> => {
    // validação local com as mesmas regras do servidor
    try {
      normalizeContent(def.key, content, true);
    } catch (e) {
      const list = (e as { errors?: string[] }).errors ?? [(e as Error).message];
      setErrors(list);
      toast.error("Corrija os campos assinalados antes de gravar.");
      return false;
    }
    setBusy("save");
    try {
      await call(`/api/site/pages/${def.key}`, { method: "PUT", json: { content, baseVersion: data.draftVersion } });
      toast.success("Rascunho gravado", { description: "O site público ainda não mudou: pré-visualize e publique." });
      await load();
      return true;
    } catch (e) {
      setErrors((e as { errors?: string[] }).errors ?? [(e as Error).message]);
      toast.error((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const preview = async () => {
    if (dirty && !(await save())) return;
    window.open(`/api/site/preview?pagina=${def.key}`, "_blank", "noopener");
  };

  const publish = async () => {
    if (dirty && !(await save())) return;
    setBusy("publish");
    try {
      const r = await call<{ publishedVersion: number }>(`/api/site/pages/${def.key}/publish`, { method: "POST" });
      toast.success(`Publicado (versão ${r.publishedVersion})`, { description: "O site público foi actualizado." });
      await load();
    } catch (e) {
      setErrors((e as { errors?: string[] }).errors ?? [(e as Error).message]);
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const discard = async () => {
    setBusy("discard");
    try {
      await call(`/api/site/pages/${def.key}/discard`, { method: "POST" });
      toast.success("Rascunho descartado");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  const restore = async (id: string) => {
    try {
      await call(`/api/site/pages/${def.key}`, { method: "PUT", json: { restore: id } });
      toast.success("Versão reposta como rascunho");
      await load();
    } catch (e) {
      toast.error((e as Error).message);
    }
  };

  const pending = data.hasDraft || dirty;

  return (
    <>
      <PageHeader
        eyebrow="Conteúdo do Site"
        title={def.label}
        description={
          <>
            Edite os textos, ligações e imagens. As alterações ficam em rascunho até serem publicadas — o público só vê a versão publicada (
            <Link href={def.path} target="_blank" className="underline">
              {def.path}
            </Link>
            ).
          </>
        }
      />

      <div className="sticky top-16 z-20 mb-6 flex flex-wrap items-center gap-3 rounded-2xl border border-graphite-100 bg-white/95 px-4 py-3 shadow-soft backdrop-blur" data-testid="site-toolbar">
        <div className="mr-auto flex flex-wrap items-center gap-2 text-xs text-graphite-600">
          {dirty ? <Badge tone="warning">Alterações por gravar</Badge> : data.hasDraft ? <Badge tone="info">Rascunho por publicar</Badge> : <Badge tone="success">Publicado</Badge>}
          <span data-testid="published-info">
            {data.publishedAt ? `Publicado: versão ${data.publishedVersion} · ${formatDateTime(data.publishedAt)} · ${data.publishedBy}` : "Conteúdo inicial do site (ainda sem publicações no painel)"}
          </span>
          {data.hasDraft && data.draftAt && <span>· Rascunho: {formatDateTime(data.draftAt)} · {data.draftBy}</span>}
        </div>
        {data.hasDraft && !dirty && (
          <Button variant="ghost" size="sm" onClick={() => setConfirm("discard")} disabled={!!busy}>
            <Undo2 className="h-4 w-4" /> Descartar rascunho
          </Button>
        )}
        <Button variant="outline" size="sm" onClick={save} loading={busy === "save"} disabled={!!busy || !dirty}>
          <Save className="h-4 w-4" /> Guardar rascunho
        </Button>
        <Button variant="outline" size="sm" onClick={preview} disabled={!!busy || !pending}>
          <Eye className="h-4 w-4" /> Pré-visualizar
        </Button>
        {data.canPublish && (
          <Button size="sm" onClick={() => setConfirm("publish")} loading={busy === "publish"} disabled={!!busy || !pending}>
            <Send className="h-4 w-4" /> Publicar
          </Button>
        )}
      </div>

      {errors.length > 0 && (
        <div className="mb-6 rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800" data-testid="content-errors">
          <p className="mb-1 font-semibold">Não foi possível gravar:</p>
          <ul className="list-disc space-y-0.5 pl-5">
            {errors.slice(0, 12).map((e, i) => (
              <li key={i}>{e}</li>
            ))}
          </ul>
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-[1fr_300px]">
        <div className="space-y-6">
          {def.sections.map((sec) => (
            <SectionEditor key={sec.key} sec={sec} value={content[sec.key] as Obj} onChange={(v) => update(sec.key, v)} />
          ))}
        </div>
        <Card className="h-fit">
          <CardHeader title="Histórico" description="Gravações e publicações desta página" />
          <ul className="divide-y divide-graphite-100 text-xs" data-testid="site-history">
            {data.history.length === 0 && <li className="px-5 py-4 text-graphite-500">Sem alterações registadas.</li>}
            {data.history.map((h) => (
              <li key={h.id} className="flex items-start gap-2 px-5 py-3">
                <History className="mt-0.5 h-3.5 w-3.5 shrink-0 text-graphite-400" />
                <div className="min-w-0 flex-1">
                  <p className="font-medium text-navy-900">
                    {ACTION_LABEL[h.action] ?? h.action} · v{h.version}
                  </p>
                  <p className="text-graphite-500">
                    {formatDateTime(h.at)} · {h.by}
                  </p>
                </div>
                <button type="button" className="text-graphite-400 hover:text-navy-900" title="Repor como rascunho" aria-label="Repor como rascunho" onClick={() => restore(h.id)}>
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        </Card>
      </div>

      <ConfirmDialog
        open={confirm === "publish"}
        onClose={() => setConfirm(null)}
        tone="primary"
        title={`Publicar “${def.label}”?`}
        description="O rascunho passa a ser o conteúdo visível no site público. A versão anterior fica no histórico."
        confirmLabel="Publicar"
        onConfirm={publish}
      />
      <ConfirmDialog
        open={confirm === "discard"}
        onClose={() => setConfirm(null)}
        title="Descartar o rascunho?"
        description="As alterações não publicadas são removidas (ficam no histórico). O site público não muda."
        confirmLabel="Descartar"
        onConfirm={discard}
      />
    </>
  );
}

function SectionEditor({ sec, value, onChange }: { sec: SectionDef; value: Obj; onChange: (v: Obj) => void }) {
  const [open, setOpen] = useState(true);
  const visible = value.visible !== false;
  return (
    <Card data-testid={`section-${sec.key}`} className={cn(!visible && "opacity-70")}>
      <CardHeader
        title={
          <button type="button" className="flex items-center gap-2 text-left" onClick={() => setOpen(!open)} aria-expanded={open}>
            <ChevronDown className={cn("h-4 w-4 transition-transform", !open && "-rotate-90")} /> {sec.label}
          </button>
        }
        description={sec.description}
        action={
          sec.canHide && (
            <label className="flex items-center gap-2 text-xs font-medium text-graphite-700">
              <input type="checkbox" className="h-4 w-4 accent-navy-900" checked={visible} onChange={(e) => onChange({ ...value, visible: e.target.checked })} aria-label={`Mostrar a secção ${sec.label}`} />
              {visible ? <Eye className="h-3.5 w-3.5" /> : <EyeOff className="h-3.5 w-3.5" />} {visible ? "Visível" : "Oculta"}
            </label>
          )
        }
      />
      {open && sec.fields.length > 0 && (
        <div className="grid gap-4 p-5 sm:grid-cols-2">
          {sec.fields.map((f) => (
            <FieldEditor key={f.key} f={f} value={value[f.key]} onChange={(v) => onChange({ ...value, [f.key]: v })} />
          ))}
        </div>
      )}
      {open && sec.fields.length === 0 && <p className="p-5 text-xs text-graphite-500">Esta secção só pode ser mostrada ou ocultada.</p>}
    </Card>
  );
}

const wide = (f: FieldDef) => f.type === "textarea" || f.type === "list" || f.type === "image";

function FieldEditor({ f, value, onChange }: { f: FieldDef; value: unknown; onChange: (v: unknown) => void }) {
  const cls = wide(f) ? "sm:col-span-2" : undefined;
  switch (f.type) {
    case "text":
      return (
        <Field label={f.label} hint={f.hint} className={cls}>
          <Input value={String(value ?? "")} maxLength={f.max ?? 200} onChange={(e) => onChange(e.target.value)} aria-label={f.label} />
        </Field>
      );
    case "textarea":
      return (
        <Field label={f.label} hint={f.hint} className={cls}>
          <Textarea rows={f.rows ?? 3} value={String(value ?? "")} maxLength={f.max ?? 5000} onChange={(e) => onChange(e.target.value)} aria-label={f.label} />
        </Field>
      );
    case "link":
      return (
        <Field label={f.label} hint={f.hint ?? "Caminho do site (/sobre), https://…, mailto: ou tel:"} className={cls}>
          <Input value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} placeholder="/contactos" aria-label={f.label} />
        </Field>
      );
    case "bool":
      return (
        <label className={cn("flex items-center gap-2 self-end text-sm text-graphite-700", cls)}>
          <input type="checkbox" className="h-4 w-4 accent-navy-900" checked={value === true} onChange={(e) => onChange(e.target.checked)} /> {f.label}
        </label>
      );
    case "select":
      return (
        <Field label={f.label} className={cls}>
          <Select value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} aria-label={f.label}>
            {f.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </Select>
        </Field>
      );
    case "date":
      return (
        <Field label={f.label} className={cls}>
          <Input type="date" value={String(value ?? "")} onChange={(e) => onChange(e.target.value)} aria-label={f.label} />
        </Field>
      );
    case "image":
      return <ImageField f={f} value={(value as SiteImageValue | null) ?? null} onChange={onChange} className={cls} />;
    case "list":
      return <ListField f={f} value={Array.isArray(value) ? (value as Obj[]) : []} onChange={onChange} />;
  }
}

function ImageField({ f, value, onChange, className }: { f: Extract<FieldDef, { type: "image" }>; value: SiteImageValue | null; onChange: (v: unknown) => void; className?: string }) {
  const input = useRef<HTMLInputElement>(null);
  const [uploading, setUploading] = useState(false);
  const upload = async (file: File) => {
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) return toast.error("Formato não suportado. Utilize JPG, PNG ou WEBP.");
    if (file.size > 5 * 1024 * 1024) return toast.error("A imagem excede 5 MB.");
    setUploading(true);
    try {
      const form = new FormData();
      form.append("file", file);
      const r = await call<{ src: string; width: number; height: number }>("/api/site/images", { method: "POST", body: form });
      onChange({ src: r.src, alt: value?.alt ?? "", width: r.width, height: r.height });
      toast.success("Imagem carregada", { description: "Indique o texto alternativo e grave o rascunho." });
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setUploading(false);
    }
  };
  return (
    <div className={cn("rounded-xl border border-graphite-100 bg-graphite-50/60 p-3", className)}>
      <p className="mb-2 text-xs font-medium text-graphite-700">{f.label}</p>
      <div className="flex flex-col gap-3 sm:flex-row">
        <div className="relative h-28 w-44 shrink-0 overflow-hidden rounded-lg bg-graphite-200">
          {/* eslint-disable-next-line @next/next/no-img-element -- pré-visualização no painel (inclui imagens de rascunho) */}
          {value?.src && <img src={value.src} alt={value.alt} className="h-full w-full object-cover" />}
        </div>
        <div className="flex flex-1 flex-col gap-2">
          <Input
            value={value?.alt ?? ""}
            onChange={(e) => value && onChange({ ...value, alt: e.target.value })}
            disabled={!value}
            maxLength={300}
            placeholder={f.decorative ? "Texto alternativo (opcional — imagem decorativa)" : "Texto alternativo (descrição da imagem)"}
            aria-label={`Texto alternativo — ${f.label}`}
          />
          <div className="flex flex-wrap gap-2">
            <input
              ref={input}
              type="file"
              accept="image/jpeg,image/png,image/webp"
              className="hidden"
              data-testid={`upload-${f.key}`}
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
            <Button size="sm" variant="outline" onClick={() => input.current?.click()} loading={uploading}>
              <ImagePlus className="h-4 w-4" /> {value ? "Substituir imagem" : "Carregar imagem"}
            </Button>
            {value && f.optional && (
              <Button size="sm" variant="ghost" onClick={() => onChange(null)}>
                <Trash2 className="h-4 w-4" /> Remover
              </Button>
            )}
          </div>
          <p className="text-[11px] text-graphite-500">JPG, PNG ou WEBP · até 5 MB.</p>
        </div>
      </div>
    </div>
  );
}

function blankItem(item: FieldDef[]): Obj {
  const o: Obj = { id: `n${Date.now().toString(36)}` };
  for (const f of item) o[f.key] = f.type === "bool" ? f.key === "visible" : f.type === "select" ? f.options[0]?.value : f.type === "image" ? null : f.type === "list" ? [] : "";
  return o;
}

function ListField({ f, value, onChange }: { f: Extract<FieldDef, { type: "list" }>; value: Obj[]; onChange: (v: unknown) => void }) {
  const [open, setOpen] = useState<string | null>(null);
  const move = (i: number, d: number) => {
    const j = i + d;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[i], next[j]] = [next[j], next[i]];
    onChange(next);
  };
  return (
    <div className="sm:col-span-2">
      <div className="mb-2 flex items-center justify-between">
        <p className="text-xs font-medium text-graphite-700">
          {f.label} <span className="text-graphite-400">({value.length})</span>
        </p>
        <Button
          size="sm"
          variant="subtle"
          disabled={value.length >= f.max}
          onClick={() => {
            const it = blankItem(f.item);
            onChange([...value, it]);
            setOpen(String(it.id));
          }}
        >
          <Plus className="h-4 w-4" /> Adicionar {f.itemLabel.toLowerCase()}
        </Button>
      </div>
      <ol className="space-y-2">
        {value.map((it, i) => {
          const id = String(it.id ?? i);
          const title = String(it[f.titleKey] ?? "") || `${f.itemLabel} ${i + 1}`;
          const hidden = it.visible === false;
          return (
            <li key={id} className="rounded-xl border border-graphite-100 bg-white">
              <div className="flex items-center gap-2 px-3 py-2">
                <button type="button" className="flex min-w-0 flex-1 items-center gap-2 text-left text-sm" onClick={() => setOpen(open === id ? null : id)} aria-expanded={open === id}>
                  <ChevronDown className={cn("h-4 w-4 shrink-0 transition-transform", open !== id && "-rotate-90")} />
                  <span className="text-xs text-graphite-400 tabular-nums">{i + 1}.</span>
                  <span className={cn("truncate font-medium text-navy-900", hidden && "text-graphite-400 line-through")}>{title}</span>
                  {hidden && <Badge>Oculto</Badge>}
                </button>
                <button type="button" className="rounded p-1 text-graphite-400 hover:text-navy-900 disabled:opacity-30" onClick={() => move(i, -1)} disabled={i === 0} aria-label="Subir">
                  <ArrowUp className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-graphite-400 hover:text-navy-900 disabled:opacity-30" onClick={() => move(i, 1)} disabled={i === value.length - 1} aria-label="Descer">
                  <ArrowDown className="h-3.5 w-3.5" />
                </button>
                <button type="button" className="rounded p-1 text-graphite-400 hover:text-red-700" onClick={() => onChange(value.filter((_, k) => k !== i))} aria-label={`Remover ${title}`}>
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
              {open === id && (
                <div className="grid gap-4 border-t border-graphite-100 p-3 sm:grid-cols-2">
                  {f.item.map((sf) => (
                    <FieldEditor key={sf.key} f={sf} value={it[sf.key]} onChange={(v) => onChange(value.map((x, k) => (k === i ? { ...x, [sf.key]: v } : x)))} />
                  ))}
                </div>
              )}
            </li>
          );
        })}
      </ol>
    </div>
  );
}
