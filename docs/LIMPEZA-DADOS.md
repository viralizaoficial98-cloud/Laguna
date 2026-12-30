# Limpeza dos dados para novo cadastro

Procedimento para deixar a base do Residencial Laguna pronta para cadastrar de novo o condomínio, preservando o site
público, as contas de utilizador (excepto a conta indicada), o histórico de migrações e a configuração técnica.

- Script: `scripts/reset-operational-data.ts` (`npm run db:reset-operational`). Por omissão faz uma **simulação**:
  - executa todas as eliminações numa transacção;
  - mede as linhas afectadas e verifica o resultado;
  - **anula** a transacção (ROLLBACK), sem gravar nada.
- Execução: só com `--execute --confirm-db=<nome da base>`.
- Validação numa cópia: `tests/reset-copia.test.ts` (`npm run test:reset-copia`). **Só numa cópia**, porque define
  palavras-passe de teste e cria registos fictícios. Recusa correr se a base não tiver "copia/copy/teste/test" no nome.
- Relatórios e manifestos ficam em `backups/`, que está fora do Git.

## 1. Regras do script

- **Sem atalhos:**
  - usa `DELETE` dentro de uma única transacção, filhos antes dos pais;
  - não usa `TRUNCATE`;
  - não desactiva as chaves estrangeiras;
  - não depende de cascatas: as sessões e os convites da conta removida, as linhas das folhas salariais e o vínculo
    das contas a moradores são tratados por instruções explícitas, antes das tabelas-mãe.
- **Concorrência:** no início, bloqueia a linha `app_meta` (`SELECT … FOR UPDATE`), o mesmo trinco das acções do
  portal. Mesmo assim, a execução deve ser feita com a aplicação **parada** (secção 5).
- **Conta a remover:** é procurada por correspondência **exacta** do e-mail (`COLLATE utf8mb4_bin`). O script
  recusa se não houver exactamente uma conta, ou se houver outra com o mesmo e-mail em maiúsculas ou com espaços.
- **Verificações antes de confirmar:** páginas do site e versões com as mesmas contagens, os mesmos ficheiros do site,
  e exactamente menos uma conta. Se alguma falhar, a transacção é anulada.
- **Recarregamento:** `app_meta.dataVersion` é incrementado, para os navegadores abertos recarregarem o estado.
- **Ficheiros:** os registos de ficheiros operacionais são apagados na transacção. Os ficheiros físicos são movidos
  num **passo separado** (`--move-files`) para uma pasta de quarentena **fora** do `STORAGE_DIR`
  (`<STORAGE_DIR>-removidos-<data>`). Nunca são apagados. Nunca é movido:
  - um ficheiro da categoria `site`;
  - um ficheiro referido por conteúdo preservado. O script pesquisa `fil_…` e `sig_…` em todas as colunas de texto
    das tabelas que ficam (site, versões, circulares, avisos, documentos, etc.);
  - o ficheiro de uma assinatura que fica.
- **Grupos opcionais:** ficam preservados até decisão; para limpar um, usar `--clear=<grupo,…>` (secção 3).

## 2. Tabelas, acção e dependências

As contagens abaixo são da **cópia da base de ensaio** e servem só para ilustrar. As de produção saem da simulação em
produção (secção 6, passo 3), que gera esta mesma tabela.

| Tabela | Antes | Depois | Acção | Dependências que podem afectar dados preservados |
| --- | ---: | ---: | --- | --- |
| `access_logs` | 36 | 0 | limpar — Visitas, registos de portaria e acessos |  |
| `access_requests` | 0 | 0 | limpar — Pedidos de acesso |  |
| `action_log` | 665 | 665 | preservar (opcional «auditoria», decisão pendente) |  |
| `active_holder_slots` | 1 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações |  |
| `active_moveouts` | 6 | 0 | limpar — Processos de desocupação (contas correntes de saída) |  |
| `apartments` | 100 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações | FK RESTRICT de charges, fraction_holders, move_outs, occupancies, payments, quotas, reservations, residents, visits |
| `app_meta` | 1 | 1 | preservar — configuração técnica (só a versão dos dados é incrementada, para os navegadores recarregarem) |  |
| `audit_entries` | 737 | 737 | preservar (opcional «auditoria», decisão pendente) |  |
| `auth_sessions` | 17 | 16 | preservar — sessões das contas preservadas (as da conta removida são apagadas) |  |
| `auth_tokens` | 284 | 222 | preservar — convites e ligações das contas preservadas (os da conta removida são apagados) |  |
| `blocks` | 10 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações | apartments.block e elevators.block (código, sem FK) |
| `budgets` | 0 | 0 | preservar (opcional «orcamento», decisão pendente) | budget_lines → budget_executions (FK RESTRICT) |
| `budget_executions` | 0 | 0 | preservar (opcional «orcamento», decisão pendente) |  |
| `budget_lines` | 0 | 0 | preservar (opcional «orcamento», decisão pendente) |  |
| `charges` | 7 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `circulars` | 10 | 10 | preservar (opcional «comunicacao», decisão pendente) |  |
| `condo_settings` | 1 | 1 | preservar — configuração (valores das quotas, prazos, taxa de reserva) |  |
| `declarations` | 54 | 0 | limpar — Declarações emitidas e pedidos |  |
| `declaration_types` | 6 | 6 | preservar — dados de referência (modelos de declaração) |  |
| `documents` | 7 | 7 | preservar (opcional «comunicacao», decisão pendente) |  |
| `elevators` | 10 | 10 | preservar (opcional «elevadores», decisão pendente) |  |
| `expenses` | 133 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `expense_classes` | 54 | 54 | preservar — dados de referência (famílias e subfamílias de despesa) |  |
| `fraction_holders` | 27 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações |  |
| `halls` | 1 | 1 | preservar — dados de referência (salão de festas) | reservations.hallId (FK RESTRICT) |
| `import_runs` | 1 | 0 | limpar — Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas |  |
| `login_attempts` | 347 | 285 | preservar — segurança de acesso (as tentativas da conta removida são apagadas) |  |
| `move_outs` | 6 | 0 | limpar — Processos de desocupação (contas correntes de saída) |  |
| `notices` | 7 | 7 | preservar (opcional «comunicacao», decisão pendente) |  |
| `notifications` | 542 | 0 | limpar — Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas |  |
| `occupancies` | 92 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações |  |
| `occurrences` | 58 | 0 | limpar — Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas |  |
| `ops_tasks` | 312 | 0 | limpar — Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas |  |
| `parties` | 31 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações | fraction_holders.partyId (FK RESTRICT) |
| `payments` | 490 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `payroll_lines` | 36 | 0 | limpar — Folhas salariais |  |
| `payroll_sheets` | 18 | 0 | limpar — Folhas salariais | payroll_lines.sheetId (FK CASCADE) — linhas apagadas antes, explicitamente |
| `pending_payment_slots` | 19 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `quotas` | 2200 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas | payments.quotaId (FK RESTRICT) — pagamentos apagados antes |
| `quota_reminders` | 15 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `reservations` | 17 | 0 | limpar — Reservas do salão |  |
| `reservation_slots` | 12 | 0 | limpar — Reservas do salão |  |
| `residents` | 93 | 0 | limpar — Blocos, fracções, proprietários, moradores, inquilinos e ocupações | users.residentId (FK SET NULL) — vínculo retirado antes por UPDATE |
| `revenues` | 7 | 0 | limpar — Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas |  |
| `scheduled_runs` | 28 | 0 | limpar — Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas |  |
| `signatures` | 25 | 24 | preservar — assinaturas das contas preservadas | circulars.signature (sig_…), stored_files |
| `site_pages` | 1 | 1 | preservar — conteúdo do site público (rascunhos e versões publicadas) | site_page_revisions.pageKey (FK RESTRICT) |
| `site_page_revisions` | 19 | 19 | preservar — histórico de versões do site |  |
| `staff_teams` | 3 | 3 | preservar — dados de referência (equipas) | staff_workers/payroll_sheets.teamId (FK RESTRICT) |
| `staff_workers` | 42 | 42 | preservar (opcional «trabalhadores», decisão pendente) |  |
| `stored_files` | 89 | 30 | preservar — ficheiros do site, assinaturas das contas preservadas e ficheiros referidos por conteúdo preservado | referidos por texto (fil_…) no site, circulares, avisos, documentos e assinaturas |
| `suppliers` | 16 | 16 | preservar (opcional «fornecedores», decisão pendente) |  |
| `users` | 22 | 21 | preservar — contas de utilizador (excepto a conta indicada; vínculos a moradores retirados) | auth_sessions/auth_tokens (FK CASCADE) — apagados antes, explicitamente |
| `user_audit_log` | 371 | 371 | preservar — histórico da gestão de utilizadores (nomes históricos mantidos) |  |
| `visits` | 6 | 0 | limpar — Visitas, registos de portaria e acessos | visit_checks.visitId (FK RESTRICT) |
| `visit_checks` | 3 | 0 | limpar — Visitas, registos de portaria e acessos |  |
| `_prisma_migrations` | 8 | 8 | preservar — histórico de migrações |  |

Dados de referência preservados:
- `condo_settings`: valores das quotas, prazos e taxa de reserva;
- `declaration_types`: modelos de declaração;
- `expense_classes`: famílias de despesa;
- `staff_teams`: equipas;
- `halls`: salão de festas;
- configuração técnica: `_prisma_migrations` e `app_meta`.

Não há tabelas partilhadas entre o site público e a operação:
- o site lê só `site_pages` e os ficheiros `stored_files` da categoria `site`;
- os comunicados públicos fazem parte do conteúdo do site, não da tabela `notices`;
- a única tabela comum é `stored_files`, que o script filtra por categoria e por referência.

## 3. Decisões pendentes (casos ambíguos)

Decididas em `docs/LIMPEZA-DADOS-EXECUCAO.md`: limpar comunicacao, fornecedores, orcamento, trabalhadores e
elevadores; preservar a auditoria.

| Grupo (`--clear=`) | Tabelas | Proposta | Porquê é ambíguo |
| --- | --- | --- | --- |
| `comunicacao` | circulars, notices, documents | **preservar** | Circulares, avisos internos e documentos (regulamento, actas) são do condomínio e não de cada fracção. Algumas circulares podem estar assinadas por contas preservadas ou pela conta removida. |
| `fornecedores` | suppliers | preservar | Os fornecedores continuam válidos; as despesas são apagadas na mesma. |
| `orcamento` | budgets, budget_lines, budget_executions | preservar | O orçamento aprovado é um dado de referência anual; a execução manual é financeira. |
| `trabalhadores` | staff_workers | preservar | É cadastro de pessoal com salários individuais. As folhas são apagadas; os trabalhadores podem ser recadastrados ou mantidos. |
| `elevadores` | elevators | preservar | Estão ligados aos códigos de bloco, sem chave estrangeira. Se os blocos forem recadastrados com os mesmos códigos, continuam correctos. |
| `auditoria` | audit_entries, action_log | preservar | Histórico de acções. Tem nomes de moradores nas descrições; apagar perde o rasto do que foi feito antes da limpeza. |

Também decididos e a confirmar:
- `notifications`, `occurrences`, `ops_tasks`, `import_runs` e `scheduled_runs` são **limpos**: são dados
  operacionais das fracções antigas.
- `user_audit_log` e `login_attempts` são **preservados**, porque são a segurança das contas que ficam. Só as tentativas
  de acesso da conta removida são apagadas.

## 4. Contas

- **Conta removida:** só a linha de `users` com o e-mail exacto, mais as respectivas sessões (`auth_sessions`),
  convites e ligações (`auth_tokens`) e tentativas de acesso (`login_attempts`).
- **Contas que dependem de um morador ou fracção** (na cópia: 6 contas de morador): a conta mantém-se, com o mesmo
  perfil, a mesma palavra-passe e o mesmo estado. Só são limpos `residentId`, `apartmentId` e `block`.
  - O morador continua a entrar e vê o portal sem fracção.
  - Depois do novo cadastro, a Administração volta a ligar a conta à fracção em **Gestão de Utilizadores** (editar →
    fracção). O portal cria de novo o cadastro de morador e a ocupação; isto foi validado na cópia.
- **Registos da conta removida que ficam no conteúdo preservado:**
  - **Nomes históricos mantêm-se** em `site_pages.draftBy/publishedBy`, `site_page_revisions.by`,
    `user_audit_log`, `circulars.author` e outros. Registam quem fez a acção na altura; nada é atribuído a outra pessoa.
  - **Identificadores históricos** (`site_page_revisions.byUserId`, `stored_files.ownerUserId` das imagens do site
    que carregou, `auth_tokens.createdBy` de convites a outras contas) ficam a apontar para uma conta que já não
    existe. Não têm chave estrangeira e o portal não os usa para dar acesso.
  - **Assinaturas da conta removida:**
    - se uma circular ou outro conteúdo preservado a referir, a assinatura é **revogada** (`active = 0`,
      `revokedAt`) e o ficheiro mantém-se, para o documento continuar a mostrar-se como foi publicado;
    - se nada a referir, a assinatura e o ficheiro são removidos.

## 5. Repovoamento e janela de manutenção

- **Emissão automática de quotas:**
  - **Interna:** um temporizador no processo Node, activo em produção salvo `QUOTA_AUTO_EMISSION=off`.
  - **Cron:** pode haver um cron `npm run quotas:emit-due` configurado no servidor.
  - **Efeito confirmado na cópia:** com a base limpa, logo que houver fracções activas emite as quotas do trimestre
    corrente (não recupera trimestres anteriores, porque não há quotas). **Decisão:** manter desligada durante o
    recadastro (`QUOTA_AUTO_EMISSION=off` e o cron comentado) e voltar a ligar quando os valores e as fracções
    estiverem conferidos.
- **Importações:** não há dados de demonstração gerados pelo servidor. Repovoam a base só se alguém as correr à mão:
  - `npm run db:import -- --apply`: dados de demonstração;
  - Administração → Importação Excel;
  - **Importação de dados** a partir de um navegador antigo.

  Não usar nenhuma delas até ao novo cadastro.
- **`db:seed-users`:** só cria contas que não existam; não volta a criar dados operacionais.
- **Janela de manutenção:**
  1. Parar o processo PM2: deixa de haver pedidos, escritas e o temporizador interno.
  2. Fazer as cópias, executar e verificar.
  3. Arrancar de novo.

  Duração prevista: 10 a 15 minutos.

## 6. Execução em produção

O servidor é `/home/laguna/laguna-novo`, com o processo PM2 `laguna-novo`. Os comandos e a recuperação estão na
resposta entregue para revisão e repetem-se aqui por ordem.

1. Confirmar o ambiente, sem mostrar credenciais:
   - `grep -c '^DATABASE_URL=' .env`
   - `grep '^STORAGE_DIR=' .env`
   - `pm2 describe laguna-novo | grep -E 'status|script path|exec cwd'`
2. Confirmar se há cron de emissão: `crontab -l | grep -n 'emit-due'`.
3. Simulação, com a aplicação a funcionar (não grava nada):
   `npm run db:reset-operational -- --remove-user=saraiva@residenciallaguna.ao`.
4. **(Recomendado) Ensaio numa cópia da base de produção:**
   - restaurar a cópia de segurança numa base temporária com "copia" no nome;
   - correr o script com `DATABASE_URL` dessa base e `--execute`;
   - correr `test:reset-copia` com uma instância temporária do portal noutra porta.
5. Com aprovação: parar o portal, fazer e verificar as cópias da base e do `STORAGE_DIR`, executar, mover os
   ficheiros, verificar, arrancar e testar `/api/health` local e público.

## 7. Recuperação

- **Base:**
  - parar o portal;
  - restaurar a cópia: `gunzip -c backups/laguna-<data>.sql.gz | mysql -u <utilizador> -p <base>`;
  - `npm run db:status` (migrações aplicadas);
  - arrancar.
- **Ficheiros:**
  - copiar de volta a quarentena: `cp -an <STORAGE_DIR>-removidos-<data>/. <STORAGE_DIR>/`;
  - ou extrair a cópia completa: `tar -xzf backups/storage-<data>.tar.gz -C <pasta-mãe do STORAGE_DIR>`.
- **Estado de partida:** a cópia da base e a do `STORAGE_DIR` foram feitas com o portal parado, por isso
  correspondem uma à outra.
