import type { Metadata } from "next";
import { FlaskConical } from "lucide-react";
import { PageHero } from "@/components/site/page-hero";
import { NoticeCard } from "@/components/site/notice-card";
import { Reveal } from "@/components/site/reveal";
import { getPublicNotices } from "@/services/public.service";
import { pic, shown, siteContent, txt } from "@/server/site-data";

export const revalidate = 3600;

export const metadata: Metadata = { title: "Comunicados", description: "Comunicados públicos do Residencial Laguna." };

export default async function ComunicadosPage() {
  const [notices, c] = await Promise.all([getPublicNotices(), siteContent("comunicados")]);
  return (
    <>
      <PageHero image={pic(c.hero, "image")?.src ?? "/images/laguna/fachadas/entrada-principal.webp"} eyebrow={txt(c.hero, "eyebrow")} title={txt(c.hero, "title")} description={txt(c.hero, "description")} crumbs={[{ label: "Comunicados" }]} />
      <section className="py-20">
        <div className="container-site">
          {shown(c.aviso) && txt(c.aviso, "text") && (
            <div className="mb-10 flex items-center gap-3 rounded-2xl border border-gold-200 bg-gold-50/70 px-5 py-4 text-sm text-gold-900">
              <FlaskConical className="h-5 w-5 shrink-0" />
              {txt(c.aviso, "text")}
            </div>
          )}
          {notices.length === 0 && <p className="text-center text-sm text-graphite-500">Não há comunicados públicos de momento.</p>}
          <div className="grid gap-6 md:grid-cols-2 lg:grid-cols-3">
            {notices.map((n, i) => (
              <Reveal key={n.slug} delay={i * 0.06}>
                <NoticeCard notice={n} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>
    </>
  );
}
