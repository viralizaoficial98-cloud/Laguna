import type { Metadata } from "next";
import { PageHero } from "@/components/site/page-hero";
import { GalleryGrid } from "@/components/site/gallery-grid";
import { getGallery } from "@/services/public.service";
import { pic, siteContent, txt } from "@/server/site-data";

export const revalidate = 3600;

export const metadata: Metadata = { title: "Galeria", description: "Fotografias reais do Residencial Laguna, em Talatona." };

export default async function GaleriaPage() {
  const [images, c] = await Promise.all([getGallery(), siteContent("galeria")]);
  return (
    <>
      <PageHero image={pic(c.hero, "image")?.src ?? "/images/laguna/lazer/piscina-e-deck.webp"} eyebrow={txt(c.hero, "eyebrow")} title={txt(c.hero, "title")} description={txt(c.hero, "description")} crumbs={[{ label: "Galeria" }]} />
      <section className="py-20">
        <div className="container-site">
          <GalleryGrid images={images} />
          {txt(c.imagens, "note") && <p className="mt-10 text-center text-xs text-graphite-400">{txt(c.imagens, "note")}</p>}
        </div>
      </section>
    </>
  );
}
