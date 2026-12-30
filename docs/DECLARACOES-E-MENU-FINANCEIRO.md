# Declarações (titular, emissão com/sem assinatura, verificação) e menu do Gestor Financeiro

## Onde está o código

| Área | Ficheiros |
| --- | --- |
| Formulário de emissão / detalhe | `src/components/app/mgmt/declarations-view.tsx` (`IssueForm`, `DeclarationDetail`) |
| Regras e emissão | `src/server/mgmt/declarations.ts` (`listEligibleHolders`, `resolveHolder`, operações `prepare`, `sign`, `issue_unsigned`, `declarationPdf`, `verifyByCode`) |
| Gerador do PDF | `src/server/mgmt/declaration-pdf.ts` |
| APIs | `GET /api/declarations/eligible`, `GET /api/declarations/:id/pdf` (`?previa=com_assinatura|sem_assinatura` para a pré-visualização) |
| Verificação pública (QR) | `src/components/auth/verify-view.tsx`, `/api/verify` |
| Menus | `src/config/navigation.ts` (`financeNavigation`), `src/components/app/topbar.tsx` (pesquisa), `src/components/app/dashboards/financeiro-dashboard.tsx` |

## 1. PDF

- Bloco de assinatura: «A Administração» logo abaixo da linha; o espaço acima da linha fica livre para a imagem
  ou para assinar à mão. O nome do signatário só aparece quando o documento é emitido com assinatura.
- Removida a linha «Bloco · Tipologia»; mantém-se «Fracção» (ex.: 06-201).
- Rodapé: «+244 927 527 294» (`siteConfig.contacts.adminPhone`), na pré-visualização e no PDF final.
- Verificado em A4 com um nome completo longo (fictício): uma página, sem sobreposições, QR legível.

## 2. Titular da declaração

- Ao escolher bloco e fracção, o formulário carrega os moradores elegíveis da unidade (titularidade → proprietário;
  residência → moradores activos e inquilino). Mudar de fracção ou de tipo limpa a selecção e recarrega a lista.
- Sem elegíveis: mensagem clara e o botão fica desactivado. O servidor também recusa.
- Num pedido do portal, o requerente vem pré-seleccionado. Se o emissor escolher outro nome, aparece um aviso com o
  novo titular e a confirmação final mostra titular, fracção e modo.
- O servidor exige `declarations.manage` e confirma que o titular pertence à fracção (422 caso contrário).
- O nome completo usado é gravado na declaração (`subjectName`) e a referência em `residentId` / `partyId`;
  alterações posteriores do cadastro não mudam um documento emitido.
- O requerente fica em `requesterResidentId` e mantém o acesso ao documento mesmo que o titular seja outro morador.

## 3. Emitir com / sem assinatura

- «Emitir com assinatura» (`declarations.sign` + imagem de assinatura activa) e «Emitir sem assinatura»
  (`declarations.manage`). Ambos exigem confirmação e geram número, data de emissão, código e QR.
- O PDF sem assinatura tem o bloco «A Administração» com a linha em branco, sem imagem e sem nota de assinatura.
- Ficam registados `signatureMode`, `issuedAt`, `issuedByUserId`, `issuedByName` (e os campos do signatário
  quando assinado), além do histórico e da auditoria.
- Descarregamento: `GET /api/declarations/:id/pdf` — Administração/Gestor/Financeiro; o morador requerente ou
  titular apenas depois de emitida. Outras contas: 403; sem sessão: 401. Assinar o papel mais tarde não altera o
  estado electrónico.

## 4. Verificação pública

- O QR contém apenas `/verificar?codigo=…` (sem dados pessoais).
- Mostra o nome completo do titular; «Assinado por Nome — Administração» ou «Emitido por Nome — Administração»
  com «Emitido sem assinatura».
- As declarações anteriores mantêm PDF, hash e código; a migração marca-as como `com_assinatura`.

## 5. Menu do Gestor Financeiro

Grupos: **Dashboard** (Dashboard financeiro), **Gestão Financeira** (Receitas, Despesas, Mapas mensal e trimestral,
Famílias de despesa, Fornecedores, Orçamento e execução, Relatórios financeiros) e **Gestão de Pessoal**
(Trabalhadores, Folhas salariais). Saem do menu: Quotas, Pagamentos e comprovativos, Registar pagamento presencial,
Conta corrente e os outros grupos. Os atalhos do dashboard e a pesquisa global seguem o mesmo menu. Os outros
perfis mantêm a navegação.

Permissões: o Gestor Financeiro recebe `staff.view` e `payroll.view` (consulta, incluindo a exportação CSV da folha).
Não recebe `staff.manage`, `payroll.manage`, `payroll.validate` nem acesso administrativo.

### Quotas, Pagamentos, Pagamento presencial, Comprovativos e Conta corrente — bloqueados também por URL e API

O Gestor Financeiro deixou de ter `quotas.manage`, `payments.review`, `payments.register`, `receipts.issue` e
`accounts.view`. Os restantes perfis mantêm-nas (Administrador e Gestor; o morador continua com as suas quotas,
pagamentos, comprovativos e recibos).

| Superfície | Comportamento para o Gestor Financeiro |
| --- | --- |
| Páginas `/painel/quotas`, `/pagamentos`, `/pagamento-presencial`, `/comprovativos`, `/conta-corrente` (e sub-rotas) | «Acesso não disponível para este perfil» |
| Acções `registerPayment`, `reviewPayment`, `emitQuotas`, `updateSettings` (valores das quotas), `decideCharge` («pago») | 403 antes de abrir a transacção (`src/server/actions.ts`); o motor volta a verificar |
| `/api/receipts/:id` (consulta, emissão, imagem da assinatura), `/api/signatures/available?use=receipts` | 403 antes de ler o pagamento |
| `/api/reminders` (lista e envio), `/api/quotas/emission` | 403 |
| `/api/files/:id` de comprovativos de pagamento | 403 (o autor e quem valida continuam a abrir) |
| `/api/state` (partilhado com o Dashboard, Receitas e Relatórios) | `quotas`, `payments` e `charges` vazios; só totais agrupados calculados no servidor (`financeSummary`, ver abaixo); sem notificações destes módulos |
| Relatórios › Pagamentos | totais por trimestre e método (sem pagamentos individuais) |

Módulos autorizados que continuam a funcionar com estes dados: Dashboard financeiro (mesmos totais), Receitas,
Despesas, Mapas, Famílias, Fornecedores, Orçamento e execução, Relatórios financeiros e Gestão de Pessoal (consulta).

### Totais agregados no servidor (`financeSummary`)

Para o Gestor Financeiro, `/api/state` não envia nenhuma linha individual de quotas, pagamentos, comprovativos ou
encargos — nem com identificadores aleatórios. O servidor (`src/domain/finance-summary.ts`, chamado em
`src/server/projection.ts`) envia apenas os agrupamentos necessários aos filtros e relatórios:

| Campo | Conteúdo |
| --- | --- |
| `quotaGroups[]` | por trimestre, bloco, tipologia da fracção, tipologia da quota, estado, prazo (`vencida`/`no_prazo`) e liquidação: `count`, `amountCents`, `paidCents`, `remainingCents` |
| `paymentGroups[]` | por trimestre da quota, bloco, tipologia, estado, método e ano do pagamento: `count`, `amountCents`, `validatedCents` |
| `arrears` | n.º de fracções com quotas vencidas por âmbito `ano\|trimestre\|bloco\|tipologia` (não se obtém somando grupos) |
| `asOf` | data (Luanda) de referência da classificação vencida/no prazo |

O Dashboard, as Receitas e os Relatórios usam a mesma função de cálculo (`computeFinance`) com os registos (restantes
perfis) ou com estes grupos (Gestor Financeiro), por isso os totais coincidem. `tests/unit.test.ts` compara as duas vias
em todas as combinações de filtros e `npm run test:financeiro` confere a resposta real de `/api/state` com a base.

### Desocupação

O Gestor Financeiro mantém a consulta financeira de cada processo: o servidor envia `moveOutAccounts` (conta corrente
calculada sobre os registos, sem referências de pagamento nem números de recibo, e os encargos da fracção em processo).
A verificação financeira corre só no servidor, sobre os registos completos. O **registo de pagamentos** da
regularização (liquidar encargos, registar quotas) fica reservado ao Administrador e ao Gestor Operacional.

Outras áreas fora destes cinco módulos que o Gestor Financeiro continua a abrir por URL directa (sem estarem no menu):
fracções, moradores (consulta), desocupações, reservas (validação de pagamentos de reservas), ocorrências (consulta),
circulares/comunicados (leitura) e declarações (descarregamento).

## Migração

`prisma/migrations/20261230000000_declaracoes_titular_emissao` (só adiciona colunas e um índice; não altera PDFs,
hashes nem códigos):

1. Cópia de segurança da base (`mysqldump`).
2. Validar numa cópia de teste com declarações existentes: `npx prisma migrate deploy` e depois
   `npx prisma migrate diff --from-config-datasource --to-schema prisma/schema.prisma` (deve sair vazio).
3. Conferir: `SELECT number, signatureMode, issuedByName, requesterResidentId FROM declarations;` — as emitidas antigas
   ficam `com_assinatura`; os pedidos do portal recebem `requesterResidentId`.
4. Em produção: `npx prisma migrate deploy`, `npm run build` e reiniciar a aplicação.

## Testes

`npm run test:declaracoes` (base de TESTE povoada, servidor em `BASE_URL`) cobre: dois moradores na mesma fracção,
fracção sem moradores, titular de outra fracção recusado, emissão sem/com assinatura, pré-visualização, conteúdo do
PDF (rodapé, «A Administração», sem «Tipologia»), requerente descarrega e outra conta recusada, verificação (nome
completo, Assinado/Emitido por), declarações antigas (código e hash) e o menu do Gestor Financeiro.

`npm run test:financeiro` usa registos existentes da base de ensaio (quota em aberto, comprovativo em análise,
pagamento com recibo, ficheiro de comprovativo, encargo) e confirma: recusa (403) do Gestor Financeiro nas páginas,
acções, recibos, lembretes, emissão e ficheiros; registos inalterados; os mesmos pedidos aceites para o
Gestor/Administrador; estado sem identificadores e com os mesmos totais; módulos autorizados a responder.
