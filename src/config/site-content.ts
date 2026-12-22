/**
 * Conteúdo editável do site público, organizado por PÁGINA e SECÇÃO.
 *
 * - A definição (campos, limites, secções que podem ser ocultadas) é partilhada pelo editor do painel,
 *   pela validação no servidor e pelas páginas públicas.
 * - Os valores por omissão são o conteúdo que o site já apresentava: passam a ser a versão inicial.
 * - Só texto, ligações e imagens: nenhum campo aceita HTML ou código (validado no servidor).
 */
import { siteConfig, siteStats } from "@/config/site";
import { galleryImages, heroSlides } from "@/data/gallery";
import { infrastructures, publicNotices } from "@/data/public-content";

// ————————————————————————— Tipos —————————————————————————

export interface SiteImageValue {
  src: string;
  alt: string;
  width?: number;
  height?: number;
}

type Base = { key: string; label: string; hint?: string };
export type FieldDef =
  | (Base & { type: "text"; max?: number; required?: boolean })
  | (Base & { type: "textarea"; max?: number; rows?: number; required?: boolean })
  | (Base & { type: "link"; required?: boolean })
  /** decorative: o texto alternativo pode ficar vazio · optional: a imagem pode ser removida */
  | (Base & { type: "image"; decorative?: boolean; optional?: boolean })
  | (Base & { type: "bool" })
  | (Base & { type: "select"; options: { value: string; label: string }[] })
  | (Base & { type: "date" })
  | (Base & { type: "list"; item: FieldDef[]; max: number; itemLabel: string; titleKey: string });

export interface SectionDef {
  key: string;
  label: string;
  description?: string;
  /** a secção pode ser ocultada no site */
  canHide: boolean;
  fields: FieldDef[];
}

export interface PageDef {
  key: SitePageKey;
  label: string;
  /** rota pública principal */
  path: string;
  /** outras rotas que dependem desta página (revalidadas ao publicar) */
  alsoRevalidate: { path: string; type?: "page" | "layout" }[];
  sections: SectionDef[];
}

export type SitePageKey = "inicio" | "sobre" | "infraestruturas" | "galeria" | "contactos" | "comunicados";
export const SITE_PAGE_KEYS: SitePageKey[] = ["inicio", "sobre", "infraestruturas", "galeria", "contactos", "comunicados"];

export type SectionValue = { visible: boolean } & Record<string, unknown>;
export type PageContent = Record<string, SectionValue>;

// ————————————————————————— Campos reutilizáveis —————————————————————————

const heading = (opts: { highlight?: boolean; button?: boolean; link?: boolean } = {}): FieldDef[] => [
  { key: "eyebrow", label: "Antetítulo", type: "text", max: 80 },
  { key: "title", label: "Título", type: "text", max: 140, required: true },
  ...(opts.highlight ? [{ key: "highlight", label: "Destaque do título (itálico dourado)", type: "text", max: 80 } as FieldDef] : []),
  { key: "description", label: "Subtítulo / texto", type: "textarea", max: 600, rows: 3 },
  ...(opts.button ? [{ key: "buttonLabel", label: "Texto do botão", type: "text", max: 60 } as FieldDef] : []),
  ...(opts.link ? [{ key: "buttonHref", label: "Ligação do botão", type: "link", hint: "Ex.: /sobre, https://…, tel:+244…" } as FieldDef] : []),
];

const pageHero = (): SectionDef => ({
  key: "hero",
  label: "Banner da página",
  canHide: false,
  fields: [
    { key: "eyebrow", label: "Antetítulo", type: "text", max: 80 },
    { key: "title", label: "Título", type: "text", max: 140, required: true },
    { key: "description", label: "Subtítulo", type: "textarea", max: 400, rows: 2 },
    { key: "image", label: "Imagem de fundo", type: "image", decorative: true },
  ],
});

const img = (src: string, alt: string, width?: number, height?: number): SiteImageValue => ({ src, alt, ...(width ? { width, height } : {}) });

export const INFRA_ICONS = [
  { value: "waves", label: "Piscina / água" },
  { value: "baby", label: "Crianças" },
  { value: "sun", label: "Sol / solário" },
  { value: "umbrella", label: "Zona de estar" },
  { value: "trees", label: "Jardim / espaços verdes" },
  { value: "door", label: "Entrada / portaria" },
  { value: "blocks", label: "Parque infantil" },
];
export const GALLERY_CATEGORIES = [
  { value: "fachadas", label: "Fachadas e edifícios" },
  { value: "lazer", label: "Piscinas e lazer" },
  { value: "areas-exteriores", label: "Áreas exteriores e jardins" },
];
export const NOTICE_CATEGORIES = ["Manutenção", "Assembleia", "Segurança", "Geral"].map((c) => ({ value: c, label: c }));

// ————————————————————————— Páginas —————————————————————————

export const SITE_PAGES: PageDef[] = [
  {
    key: "inicio",
    label: "Página inicial",
    path: "/",
    alsoRevalidate: [],
    sections: [
      {
        key: "hero",
        label: "Banner principal (diapositivos)",
        canHide: false,
        fields: [
          {
            key: "slides",
            label: "Diapositivos",
            type: "list",
            max: 8,
            itemLabel: "Diapositivo",
            titleKey: "title",
            item: [
              { key: "visible", label: "Mostrar este diapositivo", type: "bool" },
              { key: "image", label: "Imagem", type: "image" },
              { key: "eyebrow", label: "Antetítulo", type: "text", max: 80 },
              { key: "title", label: "Título", type: "text", max: 80, required: true },
              { key: "highlight", label: "Destaque", type: "text", max: 80 },
              { key: "text", label: "Texto", type: "textarea", max: 300, rows: 2 },
              { key: "ctaLabel", label: "Texto do botão", type: "text", max: 60 },
              { key: "ctaHref", label: "Ligação do botão", type: "link" },
            ],
          },
        ],
      },
      {
        key: "apresentacao",
        label: "Apresentação institucional",
        canHide: true,
        fields: [
          ...heading({ highlight: true, button: true, link: true }),
          { key: "image", label: "Imagem principal", type: "image" },
          { key: "image2", label: "Imagem secundária", type: "image" },
          { key: "badgeLabel", label: "Etiqueta — antetítulo", type: "text", max: 40 },
          { key: "badgeTitle", label: "Etiqueta — título", type: "text", max: 40 },
          { key: "badgeText", label: "Etiqueta — texto", type: "text", max: 60 },
          {
            key: "pillars",
            label: "Pontos fortes",
            type: "list",
            max: 9,
            itemLabel: "Ponto forte",
            titleKey: "title",
            item: [
              { key: "title", label: "Título", type: "text", max: 60, required: true },
              { key: "text", label: "Texto", type: "textarea", max: 200, rows: 2 },
            ],
          },
        ],
      },
      {
        key: "indicadores",
        label: "Indicadores",
        canHide: true,
        fields: [
          {
            key: "items",
            label: "Indicadores",
            type: "list",
            max: 8,
            itemLabel: "Indicador",
            titleKey: "label",
            item: [
              { key: "label", label: "Rótulo", type: "text", max: 40, required: true },
              { key: "value", label: "Valor (vazio = “Por confirmar”)", type: "text", max: 30 },
              { key: "hint", label: "Nota", type: "text", max: 160 },
            ],
          },
          { key: "note", label: "Nota por baixo dos indicadores", type: "text", max: 200 },
        ],
      },
      { key: "infraestruturas", label: "Infraestruturas (destaques)", description: "Mostra as primeiras 6 infraestruturas confirmadas da página Infraestruturas.", canHide: true, fields: heading({ highlight: true, button: true }) },
      { key: "apartamentos", label: "Apartamentos", canHide: true, fields: heading({ highlight: true, button: true }) },
      { key: "galeria", label: "Galeria (destaques)", description: "Mostra as imagens da Galeria marcadas como “destaque na página inicial”.", canHide: true, fields: heading({ button: true }) },
      { key: "comunicados", label: "Comunicados (3 mais recentes)", canHide: true, fields: heading({ button: true }) },
      { key: "contactos", label: "Contactos e formulário", description: "Os telefones e a morada vêm da página Contactos.", canHide: true, fields: heading({ highlight: true }) },
    ],
  },
  {
    key: "sobre",
    label: "Sobre / apresentação",
    path: "/sobre",
    alsoRevalidate: [],
    sections: [
      pageHero(),
      {
        key: "apresentacao",
        label: "Apresentação",
        canHide: true,
        fields: [
          { key: "eyebrow", label: "Antetítulo", type: "text", max: 80 },
          { key: "title", label: "Título", type: "text", max: 140, required: true },
          { key: "highlight", label: "Destaque do título", type: "text", max: 80 },
          { key: "body", label: "Texto (parágrafos separados por uma linha em branco)", type: "textarea", max: 5000, rows: 8 },
          { key: "note", label: "Nota em destaque (opcional)", type: "textarea", max: 600, rows: 2 },
          { key: "image1", label: "Imagem grande", type: "image" },
          { key: "image2", label: "Imagem pequena 1", type: "image" },
          { key: "image3", label: "Imagem pequena 2", type: "image" },
        ],
      },
      {
        key: "caracteristicas",
        label: "Características",
        canHide: true,
        fields: [
          ...heading(),
          { key: "items", label: "Características", type: "list", max: 12, itemLabel: "Característica", titleKey: "text", item: [{ key: "text", label: "Texto", type: "text", max: 200, required: true }] },
        ],
      },
      {
        key: "valores",
        label: "Valores",
        canHide: true,
        fields: [
          { key: "eyebrow", label: "Antetítulo", type: "text", max: 80 },
          { key: "title", label: "Título", type: "text", max: 140, required: true },
          {
            key: "items",
            label: "Valores",
            type: "list",
            max: 8,
            itemLabel: "Valor",
            titleKey: "title",
            item: [
              { key: "title", label: "Título", type: "text", max: 60, required: true },
              { key: "text", label: "Texto", type: "textarea", max: 300, rows: 2 },
            ],
          },
        ],
      },
      {
        key: "indicadores",
        label: "Indicadores e botões finais",
        description: "Os valores dos indicadores são editados na Página inicial › Indicadores.",
        canHide: true,
        fields: [
          { key: "button1Label", label: "Botão 1 — texto", type: "text", max: 60 },
          { key: "button1Href", label: "Botão 1 — ligação", type: "link" },
          { key: "button2Label", label: "Botão 2 — texto", type: "text", max: 60 },
          { key: "button2Href", label: "Botão 2 — ligação", type: "link" },
        ],
      },
    ],
  },
  {
    key: "infraestruturas",
    label: "Infraestruturas",
    path: "/infraestruturas",
    alsoRevalidate: [{ path: "/" }],
    sections: [
      pageHero(),
      {
        key: "lista",
        label: "Infraestruturas",
        canHide: false,
        fields: [
          {
            key: "items",
            label: "Infraestruturas",
            type: "list",
            max: 20,
            itemLabel: "Infraestrutura",
            titleKey: "name",
            item: [
              { key: "visible", label: "Mostrar no site", type: "bool" },
              { key: "name", label: "Nome", type: "text", max: 80, required: true },
              { key: "summary", label: "Resumo", type: "text", max: 200 },
              { key: "description", label: "Descrição", type: "textarea", max: 1500, rows: 3 },
              { key: "image", label: "Imagem", type: "image" },
              { key: "icon", label: "Ícone", type: "select", options: INFRA_ICONS },
              { key: "confirmed", label: "Confirmada pela administração (sem a etiqueta “A confirmar”)", type: "bool" },
            ],
          },
        ],
      },
    ],
  },
  {
    key: "galeria",
    label: "Galeria",
    path: "/galeria",
    alsoRevalidate: [{ path: "/" }],
    sections: [
      pageHero(),
      {
        key: "imagens",
        label: "Imagens da galeria",
        description: "A ordem da lista é a ordem no site.",
        canHide: false,
        fields: [
          {
            key: "items",
            label: "Imagens",
            type: "list",
            max: 60,
            itemLabel: "Imagem",
            titleKey: "title",
            item: [
              { key: "visible", label: "Mostrar na galeria", type: "bool" },
              { key: "featured", label: "Destaque na página inicial", type: "bool" },
              { key: "image", label: "Imagem", type: "image" },
              { key: "title", label: "Legenda", type: "text", max: 80, required: true },
              { key: "category", label: "Categoria", type: "select", options: GALLERY_CATEGORIES },
              { key: "credit", label: "Crédito (opcional)", type: "text", max: 120 },
            ],
          },
          { key: "note", label: "Nota no fim da galeria", type: "text", max: 300 },
        ],
      },
    ],
  },
  {
    key: "contactos",
    label: "Contactos",
    path: "/contactos",
    alsoRevalidate: [{ path: "/" }],
    sections: [
      pageHero(),
      {
        key: "dados",
        label: "Dados de contacto",
        description: "Campos vazios aparecem como “Por confirmar pela administração”. Também usados na página inicial.",
        canHide: false,
        fields: [
          { key: "address", label: "Morada", type: "text", max: 200 },
          { key: "phone", label: "Telefone", type: "text", max: 40 },
          { key: "adminPhone", label: "Telefone da Administração", type: "text", max: 40 },
          { key: "adminName", label: "Nome do administrador (junto ao telefone)", type: "text", max: 80 },
          { key: "email", label: "Email", type: "text", max: 120 },
          { key: "officeHours", label: "Horário de atendimento", type: "text", max: 120 },
        ],
      },
      {
        key: "formulario",
        label: "Formulário de contacto",
        canHide: true,
        fields: [
          { key: "title", label: "Título", type: "text", max: 80, required: true },
          { key: "description", label: "Texto", type: "text", max: 200 },
        ],
      },
      { key: "mapa", label: "Mapa de localização", canHide: true, fields: [] },
    ],
  },
  {
    key: "comunicados",
    label: "Comunicados públicos",
    path: "/comunicados",
    alsoRevalidate: [{ path: "/" }, { path: "/(site)/comunicados/[slug]", type: "page" }],
    sections: [
      pageHero(),
      { key: "aviso", label: "Aviso no topo da lista", canHide: true, fields: [{ key: "text", label: "Texto", type: "text", max: 300 }] },
      {
        key: "lista",
        label: "Comunicados",
        description: "Comunicados do site público. As circulares e os comunicados internos aos moradores continuam no painel (Comunicação).",
        canHide: false,
        fields: [
          {
            key: "items",
            label: "Comunicados",
            type: "list",
            max: 60,
            itemLabel: "Comunicado",
            titleKey: "title",
            item: [
              { key: "visible", label: "Publicado no site", type: "bool" },
              { key: "title", label: "Título", type: "text", max: 140, required: true },
              { key: "slug", label: "Endereço (gerado a partir do título se vazio)", type: "text", max: 80 },
              { key: "date", label: "Data", type: "date" },
              { key: "category", label: "Categoria", type: "select", options: NOTICE_CATEGORIES },
              { key: "excerpt", label: "Resumo", type: "textarea", max: 400, rows: 2 },
              { key: "body", label: "Texto (parágrafos separados por uma linha em branco)", type: "textarea", max: 10000, rows: 8 },
              { key: "image", label: "Imagem (opcional)", type: "image", decorative: true, optional: true },
              { key: "isDemo", label: "Marcar como “Conteúdo de teste”", type: "bool" },
            ],
          },
        ],
      },
    ],
  },
];

export function pageDef(key: string): PageDef | undefined {
  return SITE_PAGES.find((p) => p.key === key);
}

// ————————————————————————— Conteúdo inicial (o que o site já mostrava) —————————————————————————

const sid = (prefix: string, i: number) => `${prefix}${i + 1}`;

export function defaultContent(key: SitePageKey): PageContent {
  switch (key) {
    case "inicio":
      return {
        hero: {
          visible: true,
          slides: heroSlides.map((s, i) => ({ id: sid("s", i), visible: true, image: img(s.image, galleryImages.find((g) => g.src === s.image)?.alt ?? s.title), eyebrow: s.eyebrow, title: s.title, highlight: s.highlight, text: s.text, ctaLabel: s.cta.label, ctaHref: s.cta.href })),
        },
        apresentacao: {
          visible: true,
          eyebrow: "Sobre o Residencial Laguna",
          title: "Um lugar para viver",
          highlight: "com tranquilidade",
          description:
            "Situado em Talatona, o Residencial Laguna reúne edifícios residenciais em torno de um espaço central de lazer, com piscinas, palmeiras e zonas de estar ao ar livre — um ambiente pensado para o conforto e a qualidade de vida de quem lá vive.",
          buttonLabel: "Conhecer o condomínio",
          buttonHref: "/sobre",
          image: img("/images/laguna/lazer/piscina-com-palmeira.webp", "Piscina com palmeira no Residencial Laguna"),
          image2: img("/images/laguna/fachadas/entrada-principal.webp", "Entrada principal do Residencial Laguna", 525, 328),
          badgeLabel: "Localização",
          badgeTitle: "Talatona",
          badgeText: "Luanda · Angola",
          pillars: [
            ["Localização em Talatona", "Numa das zonas residenciais de referência de Luanda Sul."],
            ["Ambiente residencial", "Palmeiras, espaços verdes e zonas de estar ao ar livre."],
            ["Conforto", "Piscinas, solário e áreas comuns cuidadas para o dia-a-dia."],
            ["Segurança", "Entrada principal com portão e acesso identificado."],
            ["Organização", "Gestão digital de quotas trimestrais, circulares, comunicados e visitas."],
            ["Qualidade de vida", "Um espaço pensado para famílias e convívio entre vizinhos."],
          ].map(([title, text], i) => ({ id: sid("p", i), title, text })),
        },
        indicadores: {
          visible: true,
          items: siteStats.map((s, i) => ({ id: sid("i", i), label: s.label, value: s.value ?? "", hint: s.hint })),
          note: "Os indicadores oficiais serão publicados após confirmação pela administração do condomínio.",
        },
        infraestruturas: { visible: true, eyebrow: "Infraestruturas", title: "Espaços pensados para", highlight: "o seu bem-estar", description: "Infraestruturas identificadas nas fotografias reais do condomínio.", buttonLabel: "Ver todas" },
        apartamentos: {
          visible: true,
          eyebrow: "Apartamentos",
          title: "Tipologias para",
          highlight: "cada família",
          description: "Apartamentos T2 e Duplex (3 quartos, sala e varanda). Áreas e características detalhadas serão publicadas após confirmação pela Administração.",
          buttonLabel: "Ver apartamentos",
        },
        galeria: { visible: true, eyebrow: "Galeria", title: "O Residencial Laguna em imagens", description: "Fotografias reais do condomínio. Clique para ampliar.", buttonLabel: "Ver Galeria Completa" },
        comunicados: { visible: true, eyebrow: "Comunicados", title: "Notícias e comunicados recentes", description: "Os comunicados abaixo são conteúdo de teste, criado para demonstrar o funcionamento do portal.", buttonLabel: "Todos os comunicados" },
        contactos: { visible: true, eyebrow: "Contactos", title: "Fale", highlight: "connosco", description: "Tem alguma questão sobre o Residencial Laguna? Envie-nos uma mensagem." },
      };
    case "sobre":
      return {
        hero: { visible: true, eyebrow: "Sobre nós", title: "Residencial Laguna", description: "Um condomínio residencial em Talatona, Luanda, onde a tranquilidade e a modernidade se encontram.", image: img("/images/laguna/lazer/piscina-vista-geral.webp", "") },
        apresentacao: {
          visible: true,
          eyebrow: "Apresentação",
          title: "Viver em Talatona,",
          highlight: "com qualidade",
          body: [
            "O Residencial Laguna é um condomínio residencial localizado em Talatona, na zona de Luanda Sul. Os edifícios residenciais desenvolvem-se em torno de um espaço central de lazer, onde as piscinas, as palmeiras e as zonas de estar criam um ambiente acolhedor e descontraído.",
            "O projecto valoriza o conforto, a segurança e a organização, oferecendo aos moradores um lugar onde é possível desfrutar da vida em família e da convivência com os vizinhos, sem sair de casa.",
          ].join("\n\n"),
          note: "Nota: o texto institucional definitivo, a história do empreendimento e os dados técnicos (número de blocos, apartamentos, áreas) serão incluídos após validação pela administração do condomínio.",
          image1: img("/images/laguna/lazer/piscina-e-deck.webp", "Deck da piscina do Residencial Laguna"),
          image2: img("/images/laguna/fachadas/edificio-residencial.webp", "Edifício residencial"),
          image3: img("/images/laguna/areas-exteriores/pergola-e-jardim.webp", "Pérgola e jardim"),
        },
        caracteristicas: {
          visible: true,
          eyebrow: "Características",
          title: "O que distingue o condomínio",
          description: "Características confirmadas a partir das fotografias reais.",
          items: [
            "Edifícios residenciais de vários pisos organizados em torno de um espaço central",
            "Piscina principal com ilha ajardinada e palmeira",
            "Piscina infantil independente",
            "Solário com espreguiçadeiras e zonas de estar com guarda-sóis",
            "Palmeiras, vasos ornamentais e pérgola em madeira",
            "Entrada principal com portão e sinalética do condomínio",
          ].map((text, i) => ({ id: sid("c", i), text })),
        },
        valores: {
          visible: true,
          eyebrow: "Valores",
          title: "Um condomínio com propósito",
          items: [
            ["Conforto", "Espaços comuns cuidados e pensados para o descanso e o convívio."],
            ["Segurança", "Acesso organizado através da entrada principal do condomínio."],
            ["Organização", "Uma gestão transparente, com comunicação digital entre a administração e os moradores."],
            ["Comunidade", "Um ambiente residencial que valoriza a boa convivência entre vizinhos."],
          ].map(([title, text], i) => ({ id: sid("v", i), title, text })),
        },
        indicadores: { visible: true, button1Label: "Ver infraestruturas", button1Href: "/infraestruturas", button2Label: "Galeria de fotografias", button2Href: "/galeria" },
      };
    case "infraestruturas":
      return {
        hero: { visible: true, eyebrow: "Infraestruturas", title: "Espaços para viver melhor", description: "Conheça as infraestruturas identificadas nas fotografias reais do Residencial Laguna.", image: img("/images/laguna/lazer/piscina-com-palmeira.webp", "") },
        lista: {
          visible: true,
          items: infrastructures.map((x) => ({ id: x.slug, visible: true, name: x.name, summary: x.summary, description: x.description, image: img(x.image, x.name), icon: x.icon, confirmed: x.confirmed })),
        },
      };
    case "galeria": {
      const featured = new Set([...galleryImages.filter((g) => !g.detailOf).map((g) => g.id), "piscina-infantil", "pergola-e-jardim"]);
      return {
        hero: { visible: true, eyebrow: "Galeria", title: "O Laguna em imagens", description: "Fotografias reais do condomínio, organizadas por categoria. Clique numa imagem para a ampliar.", image: img("/images/laguna/lazer/piscina-e-deck.webp", "") },
        imagens: {
          visible: true,
          items: galleryImages.map((g) => ({ id: g.id, visible: true, featured: featured.has(g.id), image: img(g.src, g.alt, g.width, g.height), title: g.title, category: g.category, credit: g.credit ?? "" })),
          note: "Algumas imagens são detalhes (recortes) das fotografias originais. Fotografias dos interiores dos apartamentos serão adicionadas brevemente.",
        },
      };
    }
    case "contactos":
      return {
        hero: { visible: true, eyebrow: "Contactos", title: "Fale connosco", description: "Envie-nos a sua mensagem ou visite-nos em Talatona.", image: img("/images/laguna/fachadas/entrada-principal.webp", "") },
        dados: {
          visible: true,
          address: `${siteConfig.location.address}, Luanda, Angola`,
          phone: siteConfig.contacts.phone ?? "",
          adminPhone: siteConfig.contacts.adminPhone ?? "",
          adminName: siteConfig.administrator.name,
          email: siteConfig.contacts.email ?? "",
          officeHours: siteConfig.contacts.officeHours ?? "",
        },
        formulario: { visible: true, title: "Envie uma mensagem", description: "Responderemos com a maior brevidade possível." },
        mapa: { visible: true },
      };
    case "comunicados":
      return {
        hero: { visible: true, eyebrow: "Comunicados", title: "Comunicados públicos", description: "Informações e avisos da administração do condomínio.", image: img("/images/laguna/fachadas/entrada-principal.webp", "") },
        aviso: { visible: true, text: "Os comunicados apresentados são conteúdo de teste, criado para demonstração do portal." },
        lista: {
          visible: true,
          items: publicNotices.map((n) => ({ id: n.slug, visible: true, title: n.title, slug: n.slug, date: n.date, category: n.category, excerpt: n.excerpt, body: n.body.join("\n\n"), image: n.image ? img(n.image, "") : null, isDemo: n.isDemo })),
        },
      };
  }
}

// ————————————————————————— Validação (cliente e servidor) —————————————————————————

/** Imagens aceites: ficheiros do site já existentes em /public/images ou imagens carregadas no painel. */
export const STATIC_IMAGE_RE = /^\/images\/[a-z0-9][a-z0-9/_.-]*\.(webp|png|jpe?g)$/i;
export const UPLOADED_IMAGE_RE = /^\/api\/site\/images\/fil_[A-Za-z0-9_-]{8,40}$/;
const INTERNAL_LINK_RE = /^\/(?!\/)[A-Za-z0-9\-._~/#?=&%]*$/;
const EXTERNAL_LINK_RE = /^https:\/\/[A-Za-z0-9.-]+(?::\d+)?(?:[/?#][^\s<>"'`]*)?$/;
const CONTACT_LINK_RE = /^(mailto:[^\s<>"'`@]+@[^\s<>"'`]+|tel:\+?[0-9 ()-]{3,30})$/;
const TAG_RE = /<\s*\/?\s*[a-z!][^>]*>/i;
const ID_RE = /^[a-z0-9_-]{1,64}$/i;
const CONTROL_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/;

export class ContentError extends Error {
  constructor(public errors: string[]) {
    super(errors.slice(0, 5).join(" "));
  }
}

export function slugify(s: string) {
  return s
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

export function isSafeLink(v: string) {
  return INTERNAL_LINK_RE.test(v) || EXTERNAL_LINK_RE.test(v) || CONTACT_LINK_RE.test(v);
}

/**
 * Normaliza e valida o conteúdo de uma página.
 * - strict: devolve erros legíveis (gravação no painel)
 * - !strict: ignora valores inválidos e usa o conteúdo inicial (leitura de dados antigos)
 */
export function normalizeContent(key: SitePageKey, input: unknown, strict: boolean): PageContent {
  const def = pageDef(key);
  if (!def) throw new ContentError(["Página desconhecida."]);
  const defaults = defaultContent(key);
  const errors: string[] = [];
  const src = (input && typeof input === "object" ? input : {}) as Record<string, unknown>;
  const out: PageContent = {};

  const fieldValue = (f: FieldDef, raw: unknown, fallback: unknown, where: string): unknown => {
    const fail = (msg: string) => {
      if (strict) errors.push(`${where}: ${msg}`);
      return fallback;
    };
    switch (f.type) {
      case "text":
      case "textarea": {
        if (raw === undefined || raw === null) raw = "";
        if (typeof raw !== "string") return fail("texto inválido.");
        const v = f.type === "text" ? raw.replace(/\s+/g, " ").trim() : raw.replace(/\r\n?/g, "\n").trim();
        const max = f.max ?? (f.type === "text" ? 200 : 5000);
        if (v.length > max) return fail(`máximo ${max} caracteres.`);
        if (TAG_RE.test(v) || CONTROL_RE.test(v)) return fail("não são permitidas etiquetas HTML nem código — apenas texto.");
        if (f.required && !v) return fail("campo obrigatório.");
        return v;
      }
      case "link": {
        if (raw === undefined || raw === null || raw === "") return f.required ? fail("indique a ligação.") : "";
        if (typeof raw !== "string") return fail("ligação inválida.");
        const v = raw.trim();
        if (v.length > 500 || !isSafeLink(v)) return fail("ligação inválida — use um caminho do site (/sobre), https://…, mailto: ou tel:.");
        return v;
      }
      case "image": {
        if (raw === undefined || raw === null || raw === "") {
          if (f.optional) return null;
          if (strict) return fail("seleccione uma imagem.");
          return fallback ?? null;
        }
        if (typeof raw !== "object") return fail("imagem inválida.");
        const r = raw as Record<string, unknown>;
        const srcV = typeof r.src === "string" ? r.src.trim() : "";
        if (!STATIC_IMAGE_RE.test(srcV) && !UPLOADED_IMAGE_RE.test(srcV)) return fail("imagem inválida (carregue-a pelo painel).");
        const alt = typeof r.alt === "string" ? r.alt.replace(/\s+/g, " ").trim() : "";
        if (alt.length > 300 || TAG_RE.test(alt)) return fail("texto alternativo inválido (máximo 300 caracteres, sem código).");
        if (!alt && !(f as { decorative?: boolean }).decorative) return fail("indique o texto alternativo da imagem (descrição para acessibilidade).");
        const w = Number(r.width);
        const h = Number(r.height);
        const dims = Number.isInteger(w) && Number.isInteger(h) && w > 0 && h > 0 && w <= 20000 && h <= 20000 ? { width: w, height: h } : {};
        return { src: srcV, alt, ...dims } satisfies SiteImageValue;
      }
      case "bool":
        if (raw === undefined) return fallback ?? false;
        if (typeof raw !== "boolean") return fail("valor inválido.");
        return raw;
      case "select": {
        if (raw === undefined || raw === "") return fallback ?? f.options[0]?.value;
        if (typeof raw !== "string" || !f.options.some((o) => o.value === raw)) return fail("opção inválida.");
        return raw;
      }
      case "date": {
        if (raw === undefined || raw === "") return fallback ?? "";
        if (typeof raw !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(raw) || Number.isNaN(Date.parse(raw))) return fail("data inválida (AAAA-MM-DD).");
        return raw;
      }
      case "list": {
        if (raw === undefined) return fallback ?? [];
        if (!Array.isArray(raw)) return fail("lista inválida.");
        if (raw.length > f.max) return fail(`máximo ${f.max} elementos.`);
        const ids = new Set<string>();
        return raw.map((it, i) => {
          const o = (it && typeof it === "object" ? it : {}) as Record<string, unknown>;
          let id = typeof o.id === "string" && ID_RE.test(o.id) ? o.id : `n${i + 1}`;
          while (ids.has(id)) id = `${id}_${i}`;
          ids.add(id);
          const item: Record<string, unknown> = { id };
          for (const sf of f.item) item[sf.key] = fieldValue(sf, o[sf.key], sf.type === "bool" ? sf.key === "visible" : sf.type === "list" ? [] : sf.type === "select" ? sf.options[0]?.value : sf.type === "image" ? null : "", `${where} › ${f.itemLabel} ${i + 1}${typeof o[f.titleKey] === "string" && o[f.titleKey] ? ` (${String(o[f.titleKey]).slice(0, 40)})` : ""} › ${sf.label}`);
          return item;
        });
      }
    }
  };

  for (const sec of def.sections) {
    const raw = (src[sec.key] && typeof src[sec.key] === "object" ? src[sec.key] : undefined) as Record<string, unknown> | undefined;
    const d = defaults[sec.key] ?? { visible: true };
    const value: SectionValue = { visible: sec.canHide ? (typeof raw?.visible === "boolean" ? raw.visible : d.visible) : true };
    for (const f of sec.fields) value[f.key] = fieldValue(f, raw ? raw[f.key] : undefined, d[f.key], `${def.label} › ${sec.label} › ${f.label}`);
    out[sec.key] = value;
  }

  // comunicados: endereços (slug) únicos, gerados a partir do título
  if (key === "comunicados") {
    const items = (out.lista.items ?? []) as Record<string, unknown>[];
    const seen = new Set<string>();
    for (const it of items) {
      let s = slugify(String(it.slug || it.title || "comunicado")) || "comunicado";
      const base = s;
      for (let n = 2; seen.has(s); n++) s = `${base}-${n}`;
      seen.add(s);
      it.slug = s;
      if (!it.date) it.date = new Date().toISOString().slice(0, 10);
    }
  }
  if (strict && errors.length) throw new ContentError(errors);
  return out;
}

/** Ficheiros carregados que o conteúdo referencia (para validar a existência e a visibilidade pública). */
export function uploadedImageIds(content: unknown): string[] {
  const ids = new Set<string>();
  const walk = (v: unknown) => {
    if (typeof v === "string") {
      const m = /^\/api\/site\/images\/(fil_[A-Za-z0-9_-]{8,40})$/.exec(v);
      if (m) ids.add(m[1]);
    } else if (Array.isArray(v)) v.forEach(walk);
    else if (v && typeof v === "object") Object.values(v).forEach(walk);
  };
  walk(content);
  return [...ids];
}
