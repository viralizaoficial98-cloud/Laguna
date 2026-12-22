"use client";

import { Blocks, Building2, ContactRound, Globe, KeySquare, Plus } from "lucide-react";
import Link from "next/link";
import type { Session } from "@/types";
import { useDemoStore } from "@/store/demo-store";
import { useBlocks } from "@/hooks/use-blocks";
import { buttonClass } from "@/components/ui/button";
import { Card, CardHeader } from "@/components/ui/card";
import { StatCard } from "@/components/ui/stat-card";
import { SiteStatusCard } from "@/components/app/site-status-card";
import { Welcome } from "./welcome";

/** Painel do Administrador de Configuração: cadastros do condomínio e conteúdo do site (sem finanças). */
export function ConfigDashboard({ session }: { session: Session }) {
  const apartments = useDemoStore((s) => s.apartments);
  const residents = useDemoStore((s) => s.residents);
  const { blocks } = useBlocks();
  const active = apartments.filter((a) => a.active);
  const steps = [
    { done: blocks.length > 0, label: "Registar os blocos do condomínio", href: "/painel/blocos" },
    { done: active.length > 0, label: "Registar as fracções de cada bloco", href: "/painel/apartamentos" },
    { done: apartments.some((a) => a.ownerName), label: "Associar proprietários às fracções", href: "/painel/proprietarios" },
    { done: false, label: "Rever os textos e as imagens do site público", href: "/painel/site" },
  ];
  return (
    <>
      <Welcome name={session.name} subtitle={`${session.title} · cadastros do condomínio e conteúdo do site público`}>
        <div className="flex flex-wrap gap-2">
          <Link href="/painel/blocos" className={buttonClass("gold")}>
            <Plus className="h-4 w-4" /> Novo bloco
          </Link>
          <Link href="/painel/apartamentos?novo=1" className={buttonClass("outline", "md", "border-white/20 bg-white/5 text-white hover:bg-white/10")}>
            <Building2 className="h-4 w-4" /> Nova fracção
          </Link>
        </div>
      </Welcome>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard index={0} highlight label="Blocos" value={blocks.filter((b) => b.active).length} icon={Blocks} hint={`${blocks.length} registados`} />
        <StatCard index={1} label="Fracções activas" value={active.length} icon={Building2} tone="gold" hint={`${apartments.length - active.length} desactivadas`} />
        <StatCard index={2} label="Moradores registados" value={residents.filter((r) => r.status === "activo").length} icon={ContactRound} tone="info" hint="cadastro de residência" />
        <StatCard index={3} label="Sem proprietário" value={active.filter((a) => !a.ownerName).length} icon={KeySquare} tone="warning" hint="fracções activas" />
      </div>
      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Configuração inicial" description="Passos recomendados" />
          <ol className="divide-y divide-graphite-100">
            {steps.map((s, i) => (
              <li key={s.label} className="flex items-center gap-3 px-5 py-3 text-sm">
                <span className={s.done ? "flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-xs font-bold text-emerald-800" : "flex h-6 w-6 items-center justify-center rounded-full bg-graphite-100 text-xs font-bold text-graphite-600"}>{s.done ? "✓" : i + 1}</span>
                <Link href={s.href} className="flex-1 text-navy-900 hover:underline">
                  {s.label}
                </Link>
              </li>
            ))}
          </ol>
          <p className="flex items-center gap-2 border-t border-graphite-100 px-5 py-3 text-xs text-graphite-500">
            <Globe className="h-3.5 w-3.5" /> Contas de acesso, pedidos de acesso e finanças são geridos pelos perfis da Administração.
          </p>
        </Card>
        <SiteStatusCard compact />
      </div>
    </>
  );
}
