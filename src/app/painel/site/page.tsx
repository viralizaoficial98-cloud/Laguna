"use client";

import { SiteStatusCard } from "@/components/app/site-status-card";
import { PageHeader } from "@/components/ui/page-header";

export default function SitePagesPage() {
  return (
    <>
      <PageHeader eyebrow="Conteúdo do Site" title="Páginas do site público" description="Escolha a página a editar. As alterações ficam em rascunho até serem publicadas." />
      <SiteStatusCard />
    </>
  );
}
