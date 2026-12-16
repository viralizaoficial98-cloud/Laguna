# Fase 2 — correcções e novas funções (11 pontos)

Referência de datas: **Africa/Luanda** (`src/lib/utils.ts` → `todayISO`, `currentYear`, `currentQuarter`, `quarterOf`).
O ano, o trimestre e as viragens (31/12 → 01/01) são calculados na hora de Luanda, no servidor e no navegador.
Testes com dados fictícios na base de ensaio.

## Resumo dos 11 pontos

| # | Ponto | Causa encontrada | Correcção | Teste |
|---|---|---|---|---|
| 1 | Pagamentos e comprovativos — filtros | Ano e trimestre começavam em "Todos"; datas no fuso do servidor/navegador | Por omissão o ano e o trimestre correntes em Luanda, aplicados no 1.º render; `?ano=&trimestre=&separador=` (com "todos") prevalecem e são actualizados ao mudar; escolha explícita mantida; com a página aberta, a viragem 31/12→01/01 acompanha só se o utilizador não escolheu outro período; ano corrente sempre na lista; botão "Todos os períodos"; indicadores do topo com o mesmo período | Navegador: abrir pelo menu → 2026 · 4.º trim.; lista filtrada; mudar de ano, recarregar; URL; relógio 31/12 23:59 → 01/01 00:59 → 2027 · 1.º trim. ✔ |
| 2 | Registar pagamento presencial — Trimestre/Quota | A lista só mostra quotas com saldo da fracção (regra correcta). Fica vazia quando a fracção está regularizada ou quando o trimestre corrente ainda não foi emitido (ponto 9) e, durante o carregamento, aparecia "sem quotas"; a única indicação era uma dica discreta. API e permissões estavam correctas (600 quotas devolvidas ao Gestor Financeiro, Gestor e Administrador). A pré-selecção `?apt=` podia perder-se se os dados chegassem depois do 1.º render | Estados explícitos: "A carregar…", falha da consulta com "Tentar novamente", "Sem quotas elegíveis" com o motivo (todas pagas / nenhuma emitida / trimestre por emitir com ligação a Quotas); cada quota identificada por ano, trimestre, saldo, valor e estado (parcial, em atraso, comprovativo em validação); servidor confirma que a quota pertence à fracção e que continua com saldo | API: várias quotas, parcial, sem saldo, fracção errada (422), quota paga (422), morador (403) ✔; navegador ✔ |
| 3 | Despesas — reconciliação | (a) os dashboards somavam 28 custos de tarefas de Manutenção (Operações) que não são lançamentos de Despesas nem aparecem nos mapas — duplicariam a factura; (b) usavam o valor base (sem IVA) em vez do líquido pago; (c) "Despesas do mês" usava a data de pagamento/registo, incluía pendentes e excluía o IVA; (d) o Executivo chamava "Despesas operacionais" ao total; (e) o saldo subtraía despesas por pagar | Fonte única `src/domain/finance-indicators.ts` (líquido, competência, anuladas excluídas, manutenção = Manutenção+Elevadores); saldo = cobrado + reservas − despesas **pagas**; custos de Operações mostrados à parte; critérios no rótulo/ajuda de cada cartão | Ver auditoria abaixo — valores esperados = obtidos; actualização após gravar ✔ |
| 4 | Menu lateral — texto branco | Itens inactivos em `navy-200/75` | Texto `#FFFFFF` em todos os itens; activo com fundo, contorno e barra dourada (`aria-current`); hover com fundo; foco de teclado com contorno dourado | 5 perfis (cor calculada = rgb(255,255,255)), foco, telemóvel ✔ |
| 5 | Favicon | Ícone por omissão do Next.js ("N") | Glifo "L" do logótipo oficial (versão branca) sobre o azul-marinho da marca; traço reforçado em 16–32 px: `src/app/favicon.ico` (16/32/48), `icon.png` (512), `apple-icon.png` (180) | Declarado e servido na página pública e no painel ✔ |
| 6 | Reservas — dias indisponíveis | Reservado a azul e bloqueio provisório a âmbar, sem estado "Indisponível" explícito | Dias reservados ou bloqueados a vermelho, com "✕" riscado (sem depender da cor), `aria-label` por dia e legenda "Indisponível"; data passada distinta; mudar de salão reinicia a selecção. Servidor já validava (motor + chave primária `reservation_slots`) — agora com a data de Luanda | API: dia livre aceite, mesmo dia recusado, outro salão livre ✔; navegador ✔ |
| 7 | Recibos — assinatura | O módulo "Assinatura electrónica" guardava a imagem mas os recibos não a usavam (gerados no navegador, sem assinatura) | Reutiliza o cadastro: o titular autoriza o uso em recibos; no fluxo do recibo escolhe-se a **assinatura gráfica** autorizada ou "sem assinatura gráfica"; pré-visualização e PDF iguais; versão emitida fixada em `payments.receiptSignature`; recibos antigos marcados como versão anterior (inalterados) | Emissão com e sem assinatura, versão preservada, recibo antigo, morador dono/alheio, Portaria, Financeiro a autorizar (403) ✔; PDF ✔ |
| 8 | Enviar lembrete | O botão só mostrava "Lembrete enviado (simulação)" — nada era enviado | `POST /api/reminders`: notificação no portal + email (SMTP); estado real: enviado / em fila (erro temporário, nova tentativa agendada) / falhou (recusa definitiva) / sem contacto / não configurado; chave do pedido única (duplo clique) e 10 min entre lembretes da mesma quota; registo em `quota_reminders` e auditoria | SMTP falso: aceite, 550, 451, sem email, sem morador, duplo clique, repetição, quota paga, perfis sem permissão ✔ |
| 9 | Emissão automática | Só manual (botão) | `emitDueQuotas` reutiliza `emitQuotas`; cron do servidor (`npm run quotas:emit-due`) e/ou agendamento interno (`src/instrumentation.ts`); recupera trimestres em falta; registo em `scheduled_runs`; estado e "Executar agora" em Quotas trimestrais | Viragem de trimestre e de ano (Luanda), repetição, concorrência agendada×2 + manual, recuperação após interrupção ✔ |
| 10 | Circulares — assinatura | O editor só reservava espaço ("assinatura digital … quando estiver configurada") | Opção visível no editor e na circular (rascunho): seleccionar/aplicar a assinatura gráfica autorizada; pré-visualização, página e PDF com a imagem; fixa após publicar (`circulars.signature`) | Circular assinada, sem assinatura configurada (instrução), Financeiro (403), publicada (409), morador destinatário/não destinatário ✔; PDF ✔ |
| 11 | Notificações de publicações | Publicar circulares/comunicados não notificava os moradores | Ao ficar publicada: uma notificação por morador do público-alvo (selecção por bloco/fracção respeitada), com título, data e ligação directa (`/painel/circulares/ver?id=` ou `/painel/comunicados?id=`); identificador = chave de deduplicação por publicação + morador; rascunho não notifica; editar/republicar não duplica; alargar destinatários só notifica os novos | Unitários + API + navegador (contador de não lidas, abrir, marcar como lida) ✔ |

## Ponto 3 — auditoria dos cartões de despesa (base de ensaio, 4.º trimestre de 2026)

Cenário fictício lançado na base de ensaio: operacional paga (Limpeza, competência 12/2026, 200 000 + IVA 28 000 = 228 000),
manutenção **pendente** (Geradores, 100 000 + 14 000 − 6 500 = 107 500), **competência 11/2026 paga a 02/12/2026** (Água, 50 000),
e uma **anulada** (77 777). Valores esperados calculados em SQL sobre os registos, independentemente do código.

Regra única (todos os cartões): origem = lançamentos de Despesas; montante = líquido; período = competência (registos antigos
sem competência: mês da data do registo); anuladas excluídas; pendentes/aprovadas/parciais contam no total e em "por pagar";
manutenção = categorias Manutenção e Elevadores (a família define a categoria); despesas por classificar incluídas no total.

Filtros comuns aos três cartões de despesa: período T4/2026 (Out–Dez); critério de data = competência (registos antigos sem
competência: mês da data do registo); estados = todos excepto anulada (a anulada de 77 777 fica fora); montante = líquido.
Todos os valores abaixo foram lidos **no mesmo momento** (estado A, antes de gravar a despesa de teste de 1 000 Kz).

| Cartão (ecrã) | Fórmula e filtros | Subtotais (estado A) | Esperado (SQL) | Obtido | Antes |
|---|---|---|---|---|---|
| Despesas do mês (competência) — Dashboard Operacional | Σ líquido, competência = 12/2026; ajuda: pagas / por pagar / ano | 228 000 (limpeza, paga) + 107 500 (gerador, pendente) | 335 500 (pagas 228 000 · por pagar 107 500 · ano 76 170 930) | 335 500 (idem) | 350 000 — valor base pela data de pagamento/registo (incluía a despesa de Novembro paga em Dezembro, a pendente pela data e excluía o IVA) |
| Despesas de manutenção — Resumo financeiro | Σ líquido das categorias Manutenção + Elevadores; tarefas de Operações à parte | 550 000 (elevadores, registo anterior) + 107 500 (gerador, pendente) | 657 500 (+ 1 812 000 de Operações fora do total) | 657 500 | 2 462 000 (650 000 base + 1 812 000 de tarefas de Operações) |
| Despesas operacionais — Resumo financeiro | total − manutenção (restantes categorias) | 7 418 500 − 657 500 | 6 761 000 | 6 761 000 | 6 733 000 (valor base) |
| Despesas totais — Dashboard Executivo (antes "Despesas operacionais") | Σ líquido de todas as categorias | 6 761 000 + 657 500 (9 lançamentos) | 7 418 500 | 7 418 500 | 9 195 000 (base + Operações, com o rótulo errado) |
| Saldo financeiro (Resumo, Executivo, Operacional) | cobrado + reservas − despesas pagas | pagas = 7 418 500 − 107 500 por pagar | 17 400 000 + 150 000 − 7 311 000 = 10 239 000 | 10 239 000 | subtraía também as despesas por pagar |

Estado B — depois de gravar, com o painel aberto, uma despesa paga de 1 000 Kz (Limpeza, competência 12/2026), os três
cartões foram lidos de novo no mesmo momento: operacionais **6 762 000** + manutenção **657 500** = totais **7 419 500**
(esperado em SQL: 6 762 000 · 657 500 · 7 419 500), actualizados em ≤ 15 s sem recarregar.

Nota de revisão: uma versão anterior desta tabela juntava o total do Executivo lido no estado B (7 419 500) com os
cartões do Resumo lidos no estado A (6 761 000 + 657 500), o que fazia parecer uma diferença de 1 000 Kz. O código estava
correcto; a reconciliação por estado está acima (`total = operacionais + manutenção` em ambos).

Outros cartões do Resumo financeiro (T4/2026) — fórmulas sem alteração, conferidas em SQL:

| Cartão | Fórmula | Esperado | Obtido |
|---|---|---|---|
| Receita prevista | Σ quotas emitidas do trimestre | 36 000 000 | 36 000 000 |
| Receita recebida | Σ valores validados das quotas do trimestre | 17 400 000 | 17 400 000 |
| Receita por cobrar | saldo das quotas no prazo (excl. em validação) | 0 | 0 |
| Dívida acumulada (vencida) | saldo das quotas vencidas (excl. em validação) | 12 300 000 · 39 quotas · 39 fracções | idem |
| Taxa de cobrança | recebido ÷ previsto | 48,3 % (42 pagas · 7 parciais) | 48,3 % |
| Pendentes de validação | comprovativos em análise | 19 · 6 300 000 | 19 · 6 300 000 |
| Pagamentos aprovados / rejeitados | comprovativos do trimestre | 50 / 0 | 50 / 0 |
| Receita de reservas | reservas confirmadas (trimestre da validação) | 150 000 | 150 000 |
| Evolução das receitas | (17 400 000 − 31 652 000) ÷ 31 652 000 | −45,0 % | −45,0 % |
| Evolução das despesas | (7 418 500 − 21 169 000) ÷ 21 169 000 | −65,0 % | −65,0 % |
| Apartamentos em atraso / Quotas parciais | fracções com quotas vencidas / quotas "parcial" | 39 / 7 | 39 / 7 |

Notas: a despesa de Novembro paga em Dezembro conta em Novembro (competência) e aparece em Dezembro só na visão de caixa
(mapas "por data de pagamento"). As receitas do módulo Receitas (não-quotas) continuam fora do saldo, como no indicador
existente — decisão a confirmar com o cliente.

## Assinatura gráfica — recibos e circulares

É uma **imagem** de assinatura ("assinatura gráfica"), não uma assinatura digital com certificado.

1. **Configurar** (Administrador ou Gestor Operacional): *Administração → Assinatura electrónica* → carregar PNG (fundo
   transparente), nome e cargo → em "Utilização da assinatura gráfica" marcar **Recibos de pagamento** e/ou **Circulares**.
2. **Recibos**: em *Pagamentos e comprovativos* (abrir o pagamento validado) ou no fim de *Registar pagamento presencial*:
   escolher a assinatura autorizada (ou "Sem assinatura gráfica") → *Pré-visualizar recibo* → *Emitir e descarregar*.
   A primeira emissão fixa a versão; o morador descarrega em *Minhas Quotas* a versão emitida (se ainda não emitida, é emitida
   com a assinatura autorizada mais recente). Sem assinatura autorizada, o fluxo mostra a instrução e o recibo sai com espaço
   para assinatura manual. Recibos anteriores a esta versão mantêm-se como foram emitidos.
3. **Circulares**: no editor (*Circulares → Emitir/Editar*) escolher "Assinatura gráfica do responsável autorizado"; ao
   *Guardar rascunho* ou *Publicar*, a assinatura é aplicada (rascunho → assinatura → publicação). Também pode ser aplicada na
   página da circular em rascunho. Depois de publicada fica fixa.

## Lembretes — verificação

- SMTP: `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_FROM` no `.env`. Sem SMTP, o lembrete é
  entregue só no portal (estado "email não configurado").
- O resultado aparece numa notificação no ecrã e por baixo do estado da quota ("lembrete dd/mm · enviado/em fila/…").
- Registos: tabela `quota_reminders` (estado, tentativas, último erro — o endereço é mostrado mascarado) e auditoria
  ("Lembrete de quota"). Os envios em fila são repetidos pela execução agendada (até 5 tentativas).

## Emissão automática das quotas — activação

Ambos os mecanismos são idempotentes e podem coexistir:

1. **Cron do servidor (recomendado)** — no cPanel → *Cron Jobs* (ou `crontab -e`), de hora a hora:
   ```
   5 * * * * cd /home/UTILIZADOR/caminho-da-app && /usr/bin/env npm run quotas:emit-due >> /home/UTILIZADOR/laguna-logs/emissao.log 2>&1
   ```
   O script lê o `.env` da aplicação e usa a hora de Luanda (a meia-noite de 01/01 em Luanda é 23:00 UTC de 31/12).
2. **Agendamento interno** — activo por omissão em produção (`QUOTA_AUTO_EMISSION`, intervalo `QUOTA_AUTO_EMISSION_MINUTES`,
   60 por omissão); desactivar com `QUOTA_AUTO_EMISSION=off` se só usar o cron.
3. **Verificar**: *Financeiro → Quotas trimestrais → Emissão automática* (última execução, trimestre corrente) ou tabela
   `scheduled_runs`. "Executar agora (recuperação)" e o botão "Emitir" continuam disponíveis (perfil com `quotas.manage`).
4. Ensaio numa base de teste: `npm run quotas:emit-due -- --now=2027-01-01T00:05:00+01:00`.

## Notificações — teste

Publicar uma circular (ou comunicado) com o Administrador/Gestor → entrar como morador destinatário → o sino mostra
"N por ler" e "Nova circular N.º …" com a data; clicar abre a circular e marca como lida. Guardar como rascunho não notifica;
editar ou republicar não duplica; uma circular só para outro bloco não chega ao morador.
