import type { Metadata } from "next";
import { Clock, Mail, MapPin, Phone } from "lucide-react";
import { PageHero } from "@/components/site/page-hero";
import { ContactForm } from "@/components/site/contact-form";
import { LocationMap } from "@/components/site/location-map";
import { Reveal } from "@/components/site/reveal";
import { pic, shown, siteContent, txt } from "@/server/site-data";

export const revalidate = 3600;

export const metadata: Metadata = { title: "Contactos", description: "Contacte o Residencial Laguna, em Talatona, Luanda." };

export default async function ContactosPage() {
  const page = await siteContent("contactos");
  const d = page.dados;
  const v = (k: string) => txt(d, k) || null;
  const items = [
    { icon: MapPin, label: "Morada", value: v("address") },
    { icon: Phone, label: "Telefone", value: v("phone") },
    { icon: Phone, label: "Administração", value: v("adminPhone") ? `${v("adminPhone")}${v("adminName") ? ` · ${v("adminName")}` : ""}` : null },
    { icon: Mail, label: "Email", value: v("email") },
    { icon: Clock, label: "Atendimento", value: v("officeHours") },
  ];
  return (
    <>
      <PageHero image={pic(page.hero, "image")?.src ?? "/images/laguna/fachadas/entrada-principal.webp"} eyebrow={txt(page.hero, "eyebrow")} title={txt(page.hero, "title")} description={txt(page.hero, "description")} crumbs={[{ label: "Contactos" }]} />
      <section className="py-20">
        <div className="container-site grid gap-12 lg:grid-cols-5">
          <div className="space-y-4 lg:col-span-2">
            {items.map((it, i) => (
              <Reveal key={it.label} delay={i * 0.06} className="flex items-start gap-4 rounded-2xl border border-graphite-100 bg-white p-5 shadow-soft">
                <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-navy-900 text-gold-300">
                  <it.icon className="h-5 w-5" />
                </span>
                <div>
                  <p className="text-[11px] font-semibold tracking-[0.2em] text-graphite-400 uppercase">{it.label}</p>
                  <p className={it.value ? "mt-1 font-medium text-navy-900" : "mt-1 text-sm text-graphite-400 italic"}>{it.value ?? "Por confirmar pela administração"}</p>
                </div>
              </Reveal>
            ))}
          </div>
          {shown(page.formulario) && (
            <Reveal className="rounded-[2rem] border border-graphite-100 bg-white p-6 shadow-lift sm:p-10 lg:col-span-3">
              <h2 className="mb-1 font-display text-3xl text-navy-900">{txt(page.formulario, "title")}</h2>
              <p className="mb-8 text-sm text-graphite-500">{txt(page.formulario, "description")}</p>
              <ContactForm />
            </Reveal>
          )}
        </div>
        {shown(page.mapa) && (
          <div className="container-site mt-16">
            <LocationMap className="h-[420px]" />
          </div>
        )}
      </section>
    </>
  );
}
