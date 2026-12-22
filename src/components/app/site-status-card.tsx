"use client";

import { ExternalLink, Globe, PencilLine } from "lucide-react";
import Link from "next/link";
import { useApi } from "@/hooks/use-api";
import { formatDateTime } from "@/lib/utils";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";

interface PageRow {
  key: string;
  label: string;
  path: string;
  hasDraft: boolean;
  draftAt: string | null;
  draftBy: string | null;
  published: boolean;
  publishedAt: string | null;
  publishedBy: string | null;
  publishedVersion: number;
}

/** Estado das páginas do site público (rascunhos por publicar e última publicação). */
export function SiteStatusCard({ compact }: { compact?: boolean }) {
  const { data, error } = useApi<{ pages: PageRow[] }>("/api/site/pages");
  return (
    <Card>
      <CardHeader title="Conteúdo do Site" description="Páginas públicas editáveis no painel" action={<Globe className="h-4 w-4 text-graphite-400" />} />
      {error && <p className="p-5 text-sm text-red-700">{error}</p>}
      {!data && !error && <p className="p-5 text-sm text-graphite-500">A carregar…</p>}
      <ul className="divide-y divide-graphite-100" data-testid="site-pages">
        {data?.pages.map((p) => (
          <li key={p.key} className="flex flex-wrap items-center gap-3 px-5 py-3">
            <div className="min-w-0 flex-1">
              <Link href={`/painel/site/${p.key}`} className="font-medium text-navy-900 hover:underline">
                {p.label}
              </Link>
              {!compact && (
                <p className="text-xs text-graphite-500">
                  {p.publishedAt ? `Publicado (v${p.publishedVersion}) ${formatDateTime(p.publishedAt)} · ${p.publishedBy}` : "Conteúdo inicial do site"}
                  {p.hasDraft && p.draftAt ? ` · rascunho de ${p.draftBy}, ${formatDateTime(p.draftAt)}` : ""}
                </p>
              )}
            </div>
            {p.hasDraft ? <Badge tone="info">Rascunho por publicar</Badge> : <Badge tone="success">Publicado</Badge>}
            <Link href={`/painel/site/${p.key}`} className="text-graphite-400 hover:text-navy-900" aria-label={`Editar ${p.label}`}>
              <PencilLine className="h-4 w-4" />
            </Link>
            <a href={p.path} target="_blank" rel="noreferrer" className="text-graphite-400 hover:text-navy-900" aria-label={`Abrir ${p.label} no site`}>
              <ExternalLink className="h-4 w-4" />
            </a>
          </li>
        ))}
      </ul>
    </Card>
  );
}
