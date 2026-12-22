import { ArrowRight, CalendarCheck2, MapPin, Phone, ShieldCheck, Sparkles, Trees, Users } from "lucide-react";
import Link from "next/link";
import { SiteImage as Image } from "@/components/site/site-image";
import { HeroSlider, type HeroSlide } from "@/components/site/hero-slider";
import { Reveal } from "@/components/site/reveal";
import { SectionHeading } from "@/components/site/section-heading";
import { InfraCard } from "@/components/site/infra-card";
import { ApartmentCard } from "@/components/site/apartment-card";
import { GalleryGrid } from "@/components/site/gallery-grid";
import { NoticeCard } from "@/components/site/notice-card";
import { ContactForm } from "@/components/site/contact-form";
import { buttonClass } from "@/components/ui/button";
import { getGallery, getInfrastructures, getPublicNotices, getTypologies } from "@/services/public.service";
import { items, pic, shown, siteContent, txt } from "@/server/site-data";

/** Revalidada ao publicar conteúdo no painel; o intervalo é só uma salvaguarda. */
export const revalidate = 3600;

const PILLAR_ICONS = [MapPin, Trees, Sparkles, ShieldCheck, CalendarCheck2, Users];

/** Título com destaque em itálico dourado (texto simples, sem HTML). */
function Titled({ title, highlight, light }: { title: string; highlight?: string; light?: boolean }) {
  return (
    <>
      {title}
      {highlight && (
        <>
          {" "}
          <em className={light ? "text-gold-300" : "text-gold-600"}>{highlight}</em>
        </>
      )}
    </>
  );
}

export default async function HomePage() {
  const [c, gallery, infras, typologies, notices, contactos] = await Promise.all([siteContent("inicio"), getGallery(), getInfrastructures(), getTypologies(), getPublicNotices(), siteContent("contactos")]);
  const featuredInfra = infras.filter((i) => i.confirmed).slice(0, 6);
  const ap = c.apresentacao;
  const slides = items(c.hero, "slides")
    .filter((s) => s.visible !== false && s.image)
    .map((s) => ({ ...s, image: s.image }) as unknown as HeroSlide);
  const pillars = items(ap, "pillars").map((p, i) => ({ icon: PILLAR_ICONS[i % PILLAR_ICONS.length], title: String(p.title ?? ""), text: String(p.text ?? "") }));
  const stats = items(c.indicadores).map((s) => ({ label: String(s.label ?? ""), value: s.value ? String(s.value) : null, hint: String(s.hint ?? "") }));
  const dados = contactos.dados;
  const apImg = pic(ap, "image");
  const apImg2 = pic(ap, "image2");

  return (
    <>
      {slides.length > 0 && <HeroSlider slides={slides} />}

      {/* Apresentação institucional */}
      {shown(ap) && (
      <section id="apresentacao" className="relative scroll-mt-20 overflow-hidden py-24 sm:py-32">
        <div className="container-site grid items-center gap-16 lg:grid-cols-2">
          <Reveal className="relative">
            <div className="relative aspect-[4/5] overflow-hidden rounded-[2rem] shadow-lift sm:aspect-[5/5.4]">
              {apImg && <Image src={apImg.src} alt={apImg.alt} fill sizes="(min-width:1024px) 45vw, 100vw" className="object-cover" />}
            </div>
            {apImg2 && (
              <div className="absolute -right-4 -bottom-10 w-[55%] overflow-hidden rounded-3xl border-[6px] border-white shadow-lift sm:-right-10">
                <Image src={apImg2.src} alt={apImg2.alt} width={apImg2.width ?? 525} height={apImg2.height ?? 328} className="h-auto w-full" />
              </div>
            )}
            {(txt(ap, "badgeLabel") || txt(ap, "badgeTitle")) && (
              <div className="absolute top-8 -left-3 rounded-2xl bg-navy-900 px-5 py-4 text-white shadow-lift sm:-left-8">
                <p className="text-[10px] tracking-[0.25em] text-gold-300 uppercase">{txt(ap, "badgeLabel")}</p>
                <p className="mt-1 font-display text-2xl">{txt(ap, "badgeTitle")}</p>
                <p className="text-xs text-navy-200">{txt(ap, "badgeText")}</p>
              </div>
            )}
          </Reveal>

          <div>
            <SectionHeading
              className="mb-8"
              eyebrow={txt(ap, "eyebrow")}
              title={<Titled title={txt(ap, "title")} highlight={txt(ap, "highlight")} />}
              description={txt(ap, "description")}
            />
            <div className="grid gap-x-8 gap-y-6 sm:grid-cols-2">
              {pillars.map((p, i) => (
                <Reveal key={p.title} delay={i * 0.06} className="group flex gap-4">
                  <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-50 text-navy-700 transition-all duration-500 group-hover:bg-navy-900 group-hover:text-gold-300">
                    <p.icon className="h-5 w-5" />
                  </span>
                  <div>
                    <p className="font-semibold text-navy-900">{p.title}</p>
                    <p className="mt-1 text-sm leading-relaxed text-graphite-500">{p.text}</p>
                  </div>
                </Reveal>
              ))}
            </div>
            {txt(ap, "buttonLabel") && txt(ap, "buttonHref") && (
              <Reveal delay={0.2}>
                <Link href={txt(ap, "buttonHref")} className={buttonClass("primary", "lg", "group mt-10")}>
                  {txt(ap, "buttonLabel")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              </Reveal>
            )}
          </div>
        </div>
      </section>
      )}

      {/* Indicadores */}
      {shown(c.indicadores) && (
      <section className="relative overflow-hidden bg-navy-950 py-20">
        <Image src="/images/laguna/lazer/piscina-vista-geral.webp" alt="" fill sizes="100vw" className="object-cover opacity-15" />
        <div className="absolute inset-0 bg-gradient-to-r from-navy-950 via-navy-950/90 to-navy-950" />
        <div className="container-site relative">
          <div className="grid gap-px overflow-hidden rounded-3xl border border-white/10 bg-white/10 sm:grid-cols-2 lg:grid-cols-4">
            {stats.map((s, i) => (
              <Reveal key={s.label} delay={i * 0.08} className="bg-navy-950/80 p-8 backdrop-blur">
                <p className="text-[11px] font-semibold tracking-[0.22em] text-gold-400 uppercase">{s.label}</p>
                <p className={`mt-4 font-display ${s.value ? "text-6xl text-white" : "text-3xl text-white/60 italic"}`}>{s.value ?? "Por confirmar"}</p>
                <p className="mt-3 text-xs leading-relaxed text-navy-200/70">{s.hint}</p>
              </Reveal>
            ))}
          </div>
          {txt(c.indicadores, "note") && <p className="mt-5 text-center text-xs text-navy-300/60">{txt(c.indicadores, "note")}</p>}
        </div>
      </section>
      )}

      {/* Infraestruturas */}
      {shown(c.infraestruturas) && (
      <section className="bg-graphite-50 py-24 sm:py-32">
        <div className="container-site">
          <SectionHeading
            eyebrow={txt(c.infraestruturas, "eyebrow")}
            title={<Titled title={txt(c.infraestruturas, "title")} highlight={txt(c.infraestruturas, "highlight")} />}
            description={txt(c.infraestruturas, "description")}
            action={
              txt(c.infraestruturas, "buttonLabel") && (
                <Link href="/infraestruturas" className={buttonClass("outline", "lg", "group")}>
                  {txt(c.infraestruturas, "buttonLabel")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              )
            }
          />
          <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
            {featuredInfra.map((infra, i) => (
              <Reveal key={infra.slug} delay={(i % 3) * 0.08}>
                <InfraCard infra={infra} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Apartamentos */}
      {shown(c.apartamentos) && (
      <section className="py-24 sm:py-32">
        <div className="container-site">
          <SectionHeading
            eyebrow={txt(c.apartamentos, "eyebrow")}
            title={<Titled title={txt(c.apartamentos, "title")} highlight={txt(c.apartamentos, "highlight")} />}
            description={txt(c.apartamentos, "description")}
            action={
              txt(c.apartamentos, "buttonLabel") && (
                <Link href="/apartamentos" className={buttonClass("outline", "lg", "group")}>
                  {txt(c.apartamentos, "buttonLabel")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              )
            }
          />
          <div className="grid gap-8 md:grid-cols-2">
            {typologies.map((t, i) => (
              <Reveal key={t.slug} delay={i * 0.1}>
                <ApartmentCard typology={t} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Galeria */}
      {shown(c.galeria) && (
      <section className="bg-graphite-50 py-24 sm:py-32">
        <div className="container-site">
          <SectionHeading align="center" eyebrow={txt(c.galeria, "eyebrow")} title={txt(c.galeria, "title")} description={txt(c.galeria, "description")} />
          <GalleryGrid images={gallery.filter((g) => g.featured)} filterable={false} />
          {txt(c.galeria, "buttonLabel") && (
            <div className="mt-10 text-center">
              <Link href="/galeria" className={buttonClass("primary", "lg", "group")}>
                {txt(c.galeria, "buttonLabel")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
              </Link>
            </div>
          )}
        </div>
      </section>
      )}

      {/* Comunicados */}
      {shown(c.comunicados) && notices.length > 0 && (
      <section className="py-24 sm:py-32">
        <div className="container-site">
          <SectionHeading
            eyebrow={txt(c.comunicados, "eyebrow")}
            title={txt(c.comunicados, "title")}
            description={txt(c.comunicados, "description")}
            action={
              txt(c.comunicados, "buttonLabel") && (
                <Link href="/comunicados" className={buttonClass("outline", "lg", "group")}>
                  {txt(c.comunicados, "buttonLabel")} <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </Link>
              )
            }
          />
          <div className="grid gap-6 md:grid-cols-3">
            {notices.slice(0, 3).map((n, i) => (
              <Reveal key={n.slug} delay={i * 0.08}>
                <NoticeCard notice={n} />
              </Reveal>
            ))}
          </div>
        </div>
      </section>
      )}

      {/* Contacto */}
      {shown(c.contactos) && (
      <section className="relative overflow-hidden bg-navy-950 py-24 sm:py-32">
        <div className="pointer-events-none absolute -top-40 -left-40 h-96 w-96 rounded-full bg-gold-500/10 blur-3xl" />
        <div className="container-site relative grid gap-14 lg:grid-cols-5">
          <div className="lg:col-span-2">
            <SectionHeading
              className="mb-8"
              light
              eyebrow={txt(c.contactos, "eyebrow")}
              title={<Titled title={txt(c.contactos, "title")} highlight={txt(c.contactos, "highlight")} light />}
              description={txt(c.contactos, "description")}
            />
            <ul className="space-y-4 text-sm text-navy-100">
              {txt(dados, "address") && (
                <li className="flex items-center gap-3">
                  <MapPin className="h-5 w-5 text-gold-400" /> {txt(dados, "address")}
                </li>
              )}
              {txt(dados, "phone") && (
                <li className="flex items-center gap-3">
                  <Phone className="h-5 w-5 text-gold-400" /> {txt(dados, "phone")}
                </li>
              )}
              {txt(dados, "adminPhone") && (
                <li className="flex items-center gap-3">
                  <Phone className="h-5 w-5 text-gold-400" /> Administração: {txt(dados, "adminPhone")}
                </li>
              )}
            </ul>
            {txt(dados, "adminName") && (
              <p className="mt-6 text-xs leading-relaxed text-navy-300/70">
                Administrador do condomínio: {txt(dados, "adminName")}. {txt(dados, "email") ? `Email: ${txt(dados, "email")}` : "Email oficial por confirmar."}
              </p>
            )}
          </div>
          <Reveal className="rounded-[2rem] bg-white p-6 shadow-lift sm:p-10 lg:col-span-3">
            <ContactForm />
          </Reveal>
        </div>
      </section>
      )}
    </>
  );
}
