# Painel de configuração — Administrador de Configuração, Blocos, Fracções e Conteúdo do Site

Este documento descreve o perfil **Administrador de Configuração**, o cadastro persistente de **blocos** e
**fracções** e a área **Conteúdo do Site** (rascunho → pré-visualização → publicação).

## 1. Perfil Administrador de Configuração (`configurador`)

Perfil separado do Administrador do Condomínio, para a configuração inicial e a manutenção dos cadastros.

| Pode | Não pode |
| --- | --- |
| Painel próprio ("Painel de configuração") com os passos iniciais | Ver ou operar cobranças, quotas, pagamentos, recibos, despesas, receitas, orçamento |
| **Cadastros do Condomínio**: Blocos, Fracções / apartamentos, Proprietários, Moradores e inquilinos, Cadastro de moradores — criar, consultar, editar, corrigir, desactivar | Folhas salariais, trabalhadores, assinaturas gráficas |
| **Conteúdo do Site**: editar, gravar rascunho, pré-visualizar e publicar as páginas públicas | Decidir pedidos de acesso (aprovar/rejeitar) |
| | Gerir contas ou permissões de outros utilizadores, auditoria |
| | Associar ou mudar um morador de fracção (a associação é feita pela aprovação de pedidos de acesso ou por quem tem `residents.manage`) |

As restrições são aplicadas **no servidor** (permissões em `src/config/permissions.ts`, projecção de dados em
`src/server/projection.ts`, validação no motor `src/domain/engine.ts`, APIs `requirePerm`) e repetidas na interface
(menu e rotas em `src/config/navigation.ts`). Uma chamada directa à API recebe `403`.

Protecções de contas:

- Alterar o e-mail ou a fracção no **cadastro** de um morador nunca altera a **conta de acesso** (`users.email`,
  `users.apartmentId`). O Administrador de Configuração não pode mudar a fracção de um morador existente nem criar um
  morador numa fracção ocupada; o próprio morador também não pode alterar a sua fracção, estado ou tipo.
- Um vínculo cadastral (proprietário/inquilino) não cria nem dá acesso a contas: as contas de morador continuam a ser
  criadas só pela aprovação de pedidos de acesso ou na Gestão de Utilizadores.

Os perfis existentes mantêm as permissões anteriores; Administrador e Gestor Operacional recebem também Blocos e
Conteúdo do Site. O Gestor Operacional (já autorizado a gerir perfis operacionais) pode criar contas de
Administrador de Configuração na **Gestão de Utilizadores**.

## 2. Criar a primeira conta (sem palavras-passe no código)

Nenhuma palavra-passe é escrita no código, nas migrações, nos argumentos ou nos logs. A conta é criada **pendente de
activação** e o titular define a palavra-passe ao abrir uma ligação de utilização única.

**Opção A — linha de comandos no servidor** (primeira instalação):

```bash
npm run users:create -- --perfil=configurador --nome="Nome Apelido" --email=nome@dominio.ao
```

O comando mostra apenas no terminal a ligação `…/activar?token=…` (válida 72 h; `--hours=N` para outra validade).
Entregue-a ao titular por um canal seguro. Para gerar nova ligação: `npm run users:activation-link -- nome@dominio.ao`.

**Opção B — Gestão de Utilizadores**: um Administrador ou Gestor Operacional abre *Gestão de Utilizadores → Novo
utilizador*, escolhe o perfil **Administrador de Configuração** e envia o convite de activação.

## 3. Blocos e fracções

- **Blocos** (`/painel/blocos`): "Novo bloco" com código (1–4 letras/algarismos, ex. `01`, `11`, `A`), nome e
  descrição opcionais; editar, activar/desactivar; contagem de fracções (liga à lista filtrada). Códigos duplicados são
  recusados sem distinguir maiúsculas. Um bloco com fracções não muda de código nem pode ser eliminado; um bloco
  desactivado não recebe novas fracções (as antigas continuam visíveis).
- **Fracções / apartamentos** (`/painel/apartamentos`): bloco (só blocos activos; o bloco histórico aparece ao editar),
  número, piso, tipologia, estado. Bloco + número é único no servidor. Antes de desactivar ou eliminar é mostrada a
  lista de vínculos (moradores, ocupações, quotas, pagamentos, recibos, encargos, reservas, mudanças, visitas,
  titulares, pedidos de acesso, declarações, ficheiros). Só se elimina uma fracção sem vínculos; com vínculos, desactiva-se
  (o histórico mantém-se). Uma fracção com morador activo não pode ser desactivada.
- Os 10 blocos fixos (01–10) foram substituídos pelo cadastro: a migração importa os blocos a partir das fracções
  existentes, preservando os códigos e os zeros à esquerda. A importação de dados regista automaticamente blocos em falta.
- "Criar fracção e retomar este pedido" (Pedidos de acesso) usa os blocos do cadastro; se o bloco do pedido não
  existir ou estiver desactivado, o formulário oferece "Registar Bloco X" / "Reactivar Bloco X".

### Guia rápido — registar um bloco e uma fracção

1. Entre com a conta de configuração → *Cadastros do Condomínio → Blocos* → **Novo bloco**.
2. Código `11`, nome "Bloco 11" → **Guardar**.
3. *Fracções / apartamentos* → **Nova fracção** → Bloco 11, número `301`, piso 3, tipologia → **Guardar**.
4. A fracção passa a estar disponível no formulário público "Solicitar acesso" e para aprovação de pedidos.

## 4. Conteúdo do Site

Área `/painel/site` com uma página de edição por página pública e secção. O público só vê a versão **publicada**.

### Guia rápido — publicar uma alteração

1. *Conteúdo do Site → Página inicial* (ou outra página).
2. Altere textos/ligações; em imagens, **Carregar/Substituir imagem** (JPG, PNG ou WEBP até 5 MB) e indique o texto
   alternativo. Use as setas para ordenar itens e a caixa "Visível" para mostrar/ocultar secções.
3. **Guardar rascunho** → **Pré-visualizar** (abre a página com a faixa "Pré-visualização do rascunho").
4. **Publicar** → confirmar. A página pública é revalidada de imediato (sem novo build). O histórico lista cada
   gravação e publicação (quem e quando) e permite repor uma versão como rascunho; "Descartar rascunho" volta à
   versão publicada.

### Páginas e campos editáveis

| Página (rota) | Secções e campos |
| --- | --- |
| Página inicial (`/`) | Banner principal: diapositivos (imagem + alt, antetítulo, título, destaque, texto, texto/ligação do botão, visível, ordem) · Apresentação (antetítulo, título, texto, pilares) · Indicadores (valor, legenda, nota) · Cabeçalhos e textos das secções Infraestruturas, Apartamentos, Galeria, Comunicados e Contactos (com botões) · mostrar/ocultar cada secção |
| Sobre / apresentação (`/sobre`) | Cabeçalho (título, subtítulo, imagem) · Apresentação (textos, nota, 3 imagens) · Características · Valores · Indicadores e botões |
| Infraestruturas (`/infraestruturas`) | Cabeçalho · Lista: nome, resumo, descrição, imagem + alt, ícone, confirmado, visível, ordem |
| Galeria (`/galeria`) | Cabeçalho · Imagens: imagem + alt, título/legenda, categoria, crédito, destaque na página inicial, visível, ordem · Nota |
| Contactos (`/contactos`) | Cabeçalho · Dados: morada, telefones, responsável, e-mail, horário · Textos do formulário · Mapa (mostrar/ocultar, texto) |
| Comunicados públicos (`/comunicados`, `/comunicados/[slug]`) | Cabeçalho · Aviso · Lista: título, endereço (slug), data, categoria, resumo, texto, imagem opcional, visível |

Regras validadas no servidor: sem HTML/caracteres de controlo; limites de tamanho; ligações só internas (`/…`),
`https://`, `mailto:` ou `tel:`; texto alternativo obrigatório (excepto imagens decorativas); imagens só do site
(`/images/…`) ou carregadas no painel (assinatura do ficheiro verificada, tamanho e dimensões limitados); conflito de
edição simultânea recusado (`409`). Imagens carregadas e ainda não publicadas não são públicas.

As circulares internas e as notificações de moradores **não** fazem parte desta área — continuam nos fluxos existentes.

Implementação: definição das páginas em `src/config/site-content.ts` (o conteúdo actual é a versão inicial),
servidor em `src/server/mgmt/site-content.ts`, APIs em `src/app/api/site/*`, leitura nas páginas públicas em
`src/server/site-data.ts` (ISR de 1 h + `revalidatePath` na publicação; pré-visualização com Draft Mode restrita a
quem edita).

## 5. Migração e publicação (deploy)

Migração `prisma/migrations/20261222000000_configuracao_blocos_site`: acrescenta o perfil `configurador` aos enums,
cria `blocks` (com importação dos blocos das fracções existentes), `site_pages` e `site_page_revisions`. Não apaga nem
altera dados existentes.

```bash
npm run db:backup        # cópia de segurança antes de migrar
npm run db:migrate       # aplica as migrações pendentes (prisma migrate deploy)
npm run build
# reiniciar a aplicação (ex.: pm2 restart laguna / reinício no painel da Hostinger)
npm run users:create -- --perfil=configurador --nome="…" --email=…   # se ainda não existir conta de configuração
```

As imagens carregadas são guardadas no armazenamento de ficheiros existente (`STORAGE_DIR`, categoria `site`) — inclua
essa pasta nas cópias de segurança. Até à primeira publicação no painel, o site mostra o conteúdo actual.

## 6. Testes

```bash
npm run test:configuracao   # BASE_URL + DATABASE_URL de TESTE; corre em base vazia e em base povoada
```

Cobre: criação da conta pela Gestão de Utilizadores e activação; painel próprio; recusa de ecrãs/operações financeiras,
pedidos de acesso, utilizadores e auditoria (também por API directa); blocos e fracções (duplicados, bloco inexistente
ou desactivado, vínculos, histórico preservado); aprovação de um pedido de acesso pelo Gestor com uma fracção do novo
cadastro e isolamento do morador; conteúdo do site (rascunho invisível ao público, pré-visualização, publicação,
imagens, validações e recusa a perfis sem permissão).
