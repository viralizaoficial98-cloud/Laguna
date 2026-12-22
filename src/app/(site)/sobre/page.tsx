import type { Metadata } from "next";
import { SiteImage as Image } from "@/components/site/site-image";
import Link from "next/link";
import { ArrowRight, Check } from "lucide-react";
import { PageHero } from "@/components/site/page-hero";
import { Reveal } from "@/components/site/reveal";
import { SectionHeading } from "@/components/site/section-heading";
import { buttonClass } from "@/components/ui/button";
import { items, paragraphs, pic, shown, siteContent, txt } from "@/server/site-data";

export const metadata: Metadata = { title: "Sobre", description: "Conheça o Residencial Laguna, condomínio residencial em Talatona, Luanda." };

export const revalidate = 3600;

export default async function SobrePage() {
  const [c, inicio] = await Promise.all([siteContent("sobre"), siteContent("inicio")]);
  const ap = c.apresentacao;
  const characteristics = items(c.caracteristicas).map((x) => String(x.text ?? ""));
  const values = items(c.valores).map((v) => ({ title: String(v.title ?? ""), text: String(v.text ?? "") }));
  const siteStats = items(inicio.indicadores).map((s) => ({ label: String(s.label ?? ""), value: s.value ? String(s.value) : null, hint: String(s.hint ?? "") }));
  const [i1, i2, i3] = [pic(ap, "image1"), pic(ap, "image2"), pic(ap, "image3")];
  const ind = c.indicadores;
  return (
    <>
      <PageHero image={pic(c.hero, "image")?.src ?? "/images/laguna/lazer/piscina-vista-geral.webp"} eyebrow={txt(c.hero, "eyebrow")} title={txt(c.hero, "title")} description={txt(c.hero, "description")} crumbs={[{ label: "Sobre" }]} />

      {shown(ap) && (
      <section className="py-24">
        <div className="container-site grid gap-16 lg:grid-cols-2">
          <div>
            <SectionHeading
              className="mb-8"
              eyebrow={txt(ap, "eyebrow")}
              title={
                <>
                  {txt(ap, "title")} {txt(ap, "highlight") && <em className="text-gold-600">{txt(ap, "highlight")}</em>}
                </>
              }
            />
            <div className="space-y-5 text-base leading-relaxed text-graphite-600">
              {paragraphs(txt(ap, "body")).map((para, k) => (
                <p key={k}>{para}</p>
              ))}
              {txt(ap, "note") && <p className="rounded-2xl border border-gold-200 bg-gold-50/60 p-4 text-sm text-gold-900">{txt(ap, "note")}</p>}
            </div>
          </div>
          <Reveal className="grid grid-cols-2 gap-4">
            {i1 && (
              <div className="relative col-span-2 aspect-[16/10] overflow-hidden rounded-3xl shadow-lift">
                <Image src={i1.src} alt={i1.alt} fill sizes="(min-width:1024px) 45vw, 100vw" className="object-cover" />
              </div>
            )}
            {i2 && (
              <div className="relative aspect-square overflow-hidden rounded-3xl shadow-soft">
                <Image src={i2.src} alt={i2.alt} fill sizes="25vw" className="object-cover" />
              </div>
            )}
            {i3 && (
              <div className="relative aspect-square overflow-hidden rounded-3xl shadow-soft">
                <Image src={i3.src} alt={i3.alt} fill sizes="25vw" className="object-cover" />
              </div>
            )}
          </Reveal>
        </div>
      </section>
      )}

      {shown(c.caracteristicas) && (
      <section className="bg-graphite-50 py-24">
        <div className="container-site grid gap-16 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <SectionHeading className="mb-6" eyebrow={txt(c.caracteristicas, "eyebrow")} title={txt(c.caracteristicas, "title")} description={txt(c.caracteristicas, "description")} />
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-3">
            {characteristics.map((c, i) => (
              <Reveal key={c} delay={i * 0.05} className="flex gap-3 rounded-2xl border border-graphite-100 bg-white p-5 shadow-soft">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gold-100 text-gold-700">
                  <Check className="h-4 w-4" />
                </span>
                <span className="text-sm text-graphite-700">{c}</span>
              </Reveal>
            ))}
          </ul>
        </div>
      </section>
      )}

      {shown(c.valores) && (
      <section className="py-24">
        <div className="container-site">
          <SectionHeading align="center" eyebrow={txt(c.valores, "eyebrow")} title={txt(c.valores, "title")} />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-4">
            {values.map((v, i) => (
              <Reveal key={v.title} delay={i * 0.08} className="group rounded-3xl border border-graphite-100 p-8 transition-all duration-500 hover:-translate-y-1 hover:border-navy-900 hover:bg-navy-900 hover:shadow-lift">
                <p className="font-display text-5xl text-gold-500">{String(i + 1).padStart(2, "0")}</p>
                <p className="mt-6 font-display text-2xl text-navy-900 transition-colors group-hover:text-white">{v.title}</p>
                <p className="mt-2 text-sm leading-relaxed text-graphite-500 transition-colors group-hover:text-navy-100">{v.text}</p>
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      )}

      {shown(ind) && (
      <section className="bg-navy-950 py-20">
        <div className="container-site">
          <div className="grid gap-px overflow-hidden rounded-3xl bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
            {siteStats.map((s) => (
              <div key={s.label} className="bg-navy-950 p-8">
                <p className="text-[11px] font-semibold tracking-[0.22em] text-gold-400 uppercase">{s.label}</p>
                <p className={`mt-3 font-display ${s.value ? "text-5xl text-white" : "text-2xl text-white/60 italic"}`}>{s.value ?? "Por confirmar"}</p>
                <p className="mt-2 text-xs text-navy-200/70">{s.hint}</p>
              </div>
            ))}
          </div>
          <div className="mt-12 flex flex-wrap justify-center gap-3">
            {txt(ind, "button1Label") && txt(ind, "button1Href") && (
              <Link href={txt(ind, "button1Href")} className={buttonClass("gold", "lg", "group")}>
                {txt(ind, "button1Label")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            )}
            {txt(ind, "button2Label") && txt(ind, "button2Href") && (
              <Link href={txt(ind, "button2Href")} className={buttonClass("outline", "lg", "border-white/25 bg-transparent text-white hover:bg-white/10")}>
                {txt(ind, "button2Label")}
              </Link>
            )}
          </div>
        </div>
      </section>
      )}
    </>
  );
}
