"use client";

import { Coins, IdCard, Sheet, Table2 } from "lucide-react";
import Link from "next/link";
import type { Session } from "@/types";
import { useDemoStore } from "@/store/demo-store";
import { competenceOf } from "@/domain/expense-maps";
import { expenseIndicators } from "@/domain/finance-indicators";
import { formatKz2 } from "@/lib/money";
import { todayISO } from "@/lib/utils";
import { buttonClass } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { Welcome } from "./welcome";

/** Dashboard da colaboradora administrativa: lançamento de despesas, mapas e Gestão de Pessoal. */
export function AssistenteDashboard({ session }: { session: Session }) {
  const expenses = useDemoStore((s) => s.expenses);
  const month = todayISO().slice(0, 7);
  const valid = expenses.filter((e) => e.status !== "anulada");
  const ind = expenseIndicators(expenses, { month });
  const unclassified = valid.filter((e) => !e.familyId).length;
  const review = valid.filter((e) => competenceOf(e).review).length;
  const net = ind.total;
  return (
    <>
      <Welcome name={session.name} subtitle={`${session.title} · despesas, mapas mensais e trimestrais, trabalhadores e folhas salariais`}>
        <div className="flex flex-wrap gap-2">
          <Link href="/painel/despesas?nova=1" className={buttonClass("gold")}>
            <Coins className="h-4 w-4" /> Lançar despesa
          </Link>
          <Link href="/painel/despesas/mapas" className={buttonClass("outline", "md", "border-white/20 bg-white/5 text-white hover:bg-white/10")}>
            <Table2 className="h-4 w-4" /> Mapas
          </Link>
        </div>
      </Welcome>
      <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard index={0} highlight label="Despesas do mês (competência)" value={formatKz2(net)} icon={Coins} hint={`${ind.count} lançamentos · líquido · pagas ${formatKz2(ind.paid)}`} />
        <StatCard index={1} label="Por classificar" value={unclassified} icon={Coins} tone="gold" hint="sem família/subfamília" />
        <StatCard index={2} label="Competência por rever" value={review} icon={Table2} tone="warning" hint="registos anteriores" />
        <StatCard index={3} label="Gestão de Pessoal" value={<Link href="/painel/pessoal/folhas" className="underline">Folhas</Link>} icon={Sheet} tone="info" hint="por mês e equipa" />
      </div>
      <div className="mt-6 flex flex-wrap gap-2">
        <Link href="/painel/pessoal/trabalhadores" className={buttonClass("outline")}>
          <IdCard className="h-4 w-4" /> Trabalhadores
        </Link>
        <Link href="/painel/pessoal/folhas" className={buttonClass("outline")}>
          <Sheet className="h-4 w-4" /> Folhas salariais
        </Link>
      </div>
    </>
  );
}
