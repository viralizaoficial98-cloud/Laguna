/**
 * Camada de serviços do portal público.
 * Galeria, infraestruturas e comunicados vêm do conteúdo publicado no painel (Conteúdo do Site);
 * sem publicação, o conteúdo inicial do site. As tipologias continuam em src/data/public-content.ts.
 */
import type { GalleryCategory, GalleryImage, Infrastructure, PublicNotice } from "@/types";
import type { SiteImageValue } from "@/config/site-content";
import { typologies } from "@/data/public-content";
import { items, paragraphs, siteContent } from "@/server/site-data";

const str = (v: unknown) => (typeof v === "string" ? v : "");
const image = (v: unknown) => (v && typeof v === "object" ? (v as SiteImageValue) : null);

export async function getGallery(): Promise<GalleryImage[]> {
  const c = await siteContent("galeria");
  return items(c.imagens)
    .filter((g) => g.visible !== false && image(g.image))
    .map((g) => {
      const im = image(g.image)!;
      return {
        id: str(g.id),
        src: im.src,
        alt: im.alt,
        title: str(g.title),
        category: (str(g.category) || "lazer") as GalleryCategory,
        width: im.width ?? 1200,
        height: im.height ?? 800,
        credit: str(g.credit) || undefined,
        featured: g.featured === true,
      };
    });
}

export async function getInfrastructures(): Promise<Infrastructure[]> {
  const c = await siteContent("infraestruturas");
  return items(c.lista)
    .filter((x) => x.visible !== false)
    .map((x) => ({
      slug: str(x.id),
      name: str(x.name),
      summary: str(x.summary),
      description: str(x.description),
      image: image(x.image)?.src ?? "/images/laguna/lazer/piscina-vista-geral.webp",
      imageAlt: image(x.image)?.alt || str(x.name),
      icon: str(x.icon) || "waves",
      confirmed: x.confirmed === true,
    }));
}

export async function getTypologies() {
  return typologies;
}

export async function getTypology(slug: string) {
  return typologies.find((t) => t.slug === slug) ?? null;
}

export async function getPublicNotices(): Promise<PublicNotice[]> {
  const c = await siteContent("comunicados");
  return items(c.lista)
    .filter((n) => n.visible !== false)
    .map((n) => ({
      slug: str(n.slug),
      title: str(n.title),
      excerpt: str(n.excerpt),
      body: paragraphs(str(n.body)),
      date: str(n.date),
      category: (str(n.category) || "Geral") as PublicNotice["category"],
      image: image(n.image)?.src,
      isDemo: n.isDemo === true,
    }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export async function getPublicNotice(slug: string) {
  return (await getPublicNotices()).find((n) => n.slug === slug) ?? null;
}
