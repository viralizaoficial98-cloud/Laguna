"use client";

import { Coins, FileText, IdCard, Landmark, PiggyBank, Sheet, Table2 } from "lucide-react";
import Link from "next/link";
import type { Session } from "@/types";
import { buttonClass } from "@/components/ui/button";
import { Welcome } from "./welcome";
import { FinanceDashboard } from "./finance-dashboard";

/**
 * Dashboard do Gestor Financeiro do Condomínio. Os atalhos seguem o menu do perfil (Gestão Financeira e
 * Gestão de Pessoal); não encaminham para quotas, pagamentos, comprovativos ou contas correntes.
 */
export function FinanceiroDashboard({ session }: { session: Session }) {
  return (
    <>
      <Welcome name={session.name} subtitle="Gestor Financeiro do Condomínio · receitas, despesas, mapas, orçamento, relatórios e pessoal">
        <div className="flex flex-wrap gap-2">
          <Link href="/painel/despesas" className={buttonClass("gold")}>
            <Coins className="h-4 w-4" /> Despesas
          </Link>
          <Link href="/painel/relatorios" className={buttonClass("outline", "md", "border-white/20 bg-white/5 text-white hover:bg-white/10")}>
            <FileText className="h-4 w-4" /> Relatórios financeiros
          </Link>
        </div>
      </Welcome>

      <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-6" data-testid="finance-shortcuts">
        {[
          { href: "/painel/receitas", label: "Receitas", icon: PiggyBank },
          { href: "/painel/despesas/mapas", label: "Mapas mensal e trimestral", icon: Table2 },
          { href: "/painel/orcamento", label: "Orçamento e execução", icon: Landmark },
          { href: "/painel/relatorios", label: "Relatórios financeiros", icon: FileText },
          { href: "/painel/pessoal/trabalhadores", label: "Trabalhadores", icon: IdCard },
          { href: "/painel/pessoal/folhas", label: "Folhas salariais", icon: Sheet },
        ].map((l) => (
          <Link key={l.href} href={l.href} className="flex items-center gap-3 rounded-2xl border border-graphite-100 bg-white p-4 text-sm font-medium text-navy-900 shadow-soft hover:border-navy-200">
            <l.icon className="h-5 w-5 shrink-0 text-gold-600" /> {l.label}
          </Link>
        ))}
      </div>

      <FinanceDashboard mode="full" />
    </>
  );
}
