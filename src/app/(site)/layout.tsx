import { Eye } from "lucide-react";
import { Header } from "@/components/site/header";
import { Footer } from "@/components/site/footer";
import { isPreview } from "@/server/site-data";

export default async function SiteLayout({ children }: { children: React.ReactNode }) {
  const preview = await isPreview();
  return (
    <>
      {preview && (
        <div role="status" data-testid="preview-banner" className="fixed inset-x-0 bottom-0 z-[60] flex flex-wrap items-center justify-center gap-3 bg-gold-400 px-4 py-2.5 text-sm font-medium text-navy-950 shadow-lift">
          <Eye className="h-4 w-4" />
          Pré-visualização do rascunho — o público continua a ver a versão publicada.
          <form action="/api/site/preview/exit" method="post">
            <button type="submit" className="rounded-lg bg-navy-950 px-3 py-1 text-xs font-semibold text-white hover:bg-navy-800">
              Sair da pré-visualização
            </button>
          </form>
        </div>
      )}
      <Header />
      <main className="min-h-screen">{children}</main>
      <Footer />
    </>
  );
}
