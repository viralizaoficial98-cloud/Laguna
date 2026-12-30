# Plano de execução da limpeza (aprovação pendente)

Complementa `docs/LIMPEZA-DADOS.md`. Este plano fixa as decisões tomadas e os comandos exactos para o servidor
`/home/laguna/laguna-novo` (processo PM2 `laguna-novo`).

## Decisões

| Item | Decisão |
| --- | --- |
| Grupos opcionais a **limpar** | `comunicacao` (circulars, notices, documents), `fornecedores` (suppliers), `orcamento` (budgets, budget_lines, budget_executions), `trabalhadores` (staff_workers), `elevadores` (elevators) |
| Grupo opcional **preservado** | `auditoria` (audit_entries, action_log) |
| Contas | removida **apenas** `saraiva@residenciallaguna.ao` (correspondência exacta do e-mail); todas as outras ficam |
| Emissão automática | `QUOTA_AUTO_EMISSION=off` durante o recadastro (a entrada existente no `.env` é substituída; se não existir, é acrescentada) |
| Cron `quotas:emit-due` | pausado durante o recadastro e reposto no fim (o script do cron **ignora** `QUOTA_AUTO_EMISSION`, que só desliga o temporizador interno do portal) |
| Script | fixado no commit `688d9b214b7f9560f951352e640fb5ec4dd69174` (`scripts/reset-operational-data.ts`, sha256 `c834bff3b46c6eb988ca1325c284f64f504d204284551dbf43da503b3c30756d`), executado num worktree separado |

Os mesmos grupos são usados na simulação e na execução (`--clear=comunicacao,fornecedores,orcamento,trabalhadores,elevadores`).

### `comunicacao` não toca no site público

- **Comunicados públicos:** a página `/comunicados` e a secção da página inicial lêem só o conteúdo do site
  (`site_pages`, chave `comunicados`, em `getPublicNotices`). O site público não consulta `notices`, `circulars` nem
  `documents`.
  - Os avisos internos marcados «Público» no painel são vistos só por quem tem sessão no portal; não aparecem no site.
  - A rota de ficheiros (`/api/files/:id`) exige sessão.
- **Ficheiros:** o site serve só ficheiros da categoria `site`, através de `/api/site/images/:id`. O script nunca move
  nem apaga esses ficheiros. Também mantém qualquer ficheiro referido pelo conteúdo do site (rascunhos, versões
  publicadas e histórico).
- **Verificação no ensaio:**
  - nenhum ficheiro referido por circulares, avisos ou documentos coincide com os ficheiros do site;
  - os comunicados públicos ficaram iguais antes e depois (3);
  - o conteúdo do site, as versões, os registos e os bytes das imagens ficaram iguais (hashes).

### Configuração explícita do ambiente alvo

O script do commit fixado lê a configuração com `import "dotenv/config"` (dotenv 18). No ensaio confirmou-se que:
- **por omissão**, lê o `.env` da **pasta corrente**;
- com **`DOTENV_CONFIG_PATH`**, lê **só** o ficheiro indicado e ignora o `.env` da pasta corrente;
- uma **variável já exportada** na shell (por exemplo um `DATABASE_URL` antigo) **prevalece** sobre o ficheiro;
- um **`STORAGE_DIR` relativo ou ausente** seria resolvido na pasta corrente, não na da aplicação.

Por isso o script corre sempre através de `scripts/limpeza-env.sh` (função `limpeza`), que:
- confirma que o worktree está em `688d9b2…` e sem alterações;
- arranca com **ambiente limpo** (`env -i`), de modo que nada herdado da shell é usado;
- passa **`DOTENV_CONFIG_PATH=<.env alvo>`** (caminho absoluto obrigatório);
- passa **`STORAGE_DIR` absoluto**, calculado como a aplicação o resolve: relativo à pasta de trabalho do processo
  PM2 (`exec cwd`) e, se estiver vazio, `<pasta>/storage`.

Validado no ensaio: corrido a partir de outra pasta, com `DATABASE_URL` e `STORAGE_DIR=/errado` exportados e um `.env`
falso na pasta corrente, o script usou a base e o armazenamento do alvo indicado. Cada execução imprime a linha
`Base: <nome> @ <host> · STORAGE_DIR=<caminho>`; confirma-a antes de passar ao passo seguinte. Os relatórios e
manifestos ficam em `/home/laguna/limpeza-688d9b2/backups/`.

## Ensaio realizado (cópia isolada de uma produção simulada)

O ensaio não usou a base de produção, porque esta sessão não tem acesso ao servidor. Montou-se a mesma disposição:
- pasta da aplicação em `cb1599c`, com `.env` com `STORAGE_DIR` relativo e `QUOTA_AUTO_EMISSION=on`;
- worktree em `688d9b2`;
- base `laguna_prod_sim`: cópia da base de ensaio com casos fictícios — imagem do site publicada e outra só em rascunho
  (uma carregada pela conta a remover), aviso «Público» com PDF, documento com ficheiro, duas assinaturas da conta
  removida (uma referida por uma circular).

Passos e resultados:
1. Cópia de segurança com `npm run db:backup`: verificada (`gunzip -t`, `-- Dump completed`, 57 `CREATE TABLE`).
2. Restauro numa base isolada `laguna_copia_reset` e cópia do armazenamento para uma pasta própria (91 ficheiros).
3. **Simulação** com os 5 grupos: os hashes antes e depois são iguais (nada gravado).
4. **Execução** na cópia: 7096 → 2454 linhas, com as contagens por tabela abaixo.
5. **Ficheiros:** 62 movidos para a quarentena; ficaram 29 (6 do site e 23 assinaturas de contas preservadas);
   0 registos sem ficheiro.
   - Manifesto: `<worktree>/backups/reset-files-20261230-151151.json`.
   - Quarentena: `<armazenamento da cópia>-removidos-20261230-151151`.
6. **Hashes iguais:** `site_pages`, `site_page_revisions`, ficheiros do site, bytes das imagens, contas preservadas,
   `user_audit_log`, `audit_entries` (734) e `action_log` (665). Contas: 22 → 21.
7. **Portal temporário** no worktree (porta 3299, ligado só à cópia, sem SMTP e com emissão desligada):
   `test:reset-copia` **28/28**.
   - Cobertura: site e imagens, conta removida recusada, entrada de Administrador, Gestor e morador preservado,
     dados vazios, novo bloco, fracções e morador, religação do morador e Solicitar acesso aprovado.
   - Depois dos testes: 0 quotas, porque a emissão estava desligada.

| Tabela | Antes | Depois | Acção |
| --- | ---: | ---: | --- |
| access_logs | 36 | 0 | apagar |
| access_requests | 0 | 0 | apagar |
| action_log | 665 | 665 | preservar (auditoria) |
| active_holder_slots | 1 | 0 | apagar |
| active_moveouts | 6 | 0 | apagar |
| apartments | 100 | 0 | apagar |
| app_meta | 1 | 1 | preservar (versão +1) |
| audit_entries | 734 | 734 | preservar (auditoria) |
| auth_sessions | 17 | 16 | só as da conta removida |
| auth_tokens | 283 | 221 | só os da conta removida |
| blocks | 10 | 0 | apagar |
| budgets / budget_lines / budget_executions | 0 / 0 / 0 | 0 / 0 / 0 | apagar (orcamento) |
| charges | 7 | 0 | apagar |
| circulars | 10 | 0 | apagar (comunicacao) |
| condo_settings | 1 | 1 | preservar |
| declarations | 54 | 0 | apagar |
| declaration_types | 6 | 6 | preservar |
| documents | 7 | 0 | apagar (comunicacao) |
| elevators | 10 | 0 | apagar (elevadores) |
| expenses | 133 | 0 | apagar |
| expense_classes | 54 | 54 | preservar |
| fraction_holders | 27 | 0 | apagar |
| halls | 1 | 1 | preservar |
| import_runs | 1 | 0 | apagar |
| login_attempts | 346 | 284 | só as da conta removida |
| move_outs | 6 | 0 | apagar |
| notices | 7 | 0 | apagar (comunicacao) |
| notifications | 542 | 0 | apagar |
| occupancies | 92 | 0 | apagar |
| occurrences | 58 | 0 | apagar |
| ops_tasks | 312 | 0 | apagar |
| parties | 31 | 0 | apagar |
| payments | 490 | 0 | apagar |
| payroll_lines | 36 | 0 | apagar |
| payroll_sheets | 18 | 0 | apagar |
| pending_payment_slots | 19 | 0 | apagar |
| quotas | 2200 | 0 | apagar |
| quota_reminders | 15 | 0 | apagar |
| reservations | 17 | 0 | apagar |
| reservation_slots | 12 | 0 | apagar |
| residents | 93 | 0 | apagar |
| revenues | 7 | 0 | apagar |
| scheduled_runs | 28 | 0 | apagar |
| signatures | 25 | 23 | as 2 da conta removida apagadas |
| site_pages | 1 | 1 | preservar |
| site_page_revisions | 16 | 16 | preservar |
| staff_teams | 3 | 3 | preservar |
| staff_workers | 42 | 0 | apagar (trabalhadores) |
| stored_files | 91 | 29 | ficheiros operacionais para a quarentena |
| suppliers | 16 | 0 | apagar (fornecedores) |
| users | 22 | 21 | só a conta removida |
| user_audit_log | 370 | 370 | preservar |
| visits | 6 | 0 | apagar |
| visit_checks | 3 | 0 | apagar |
| _prisma_migrations | 8 | 8 | preservar |

## Comandos no servidor

Correr todas as fases na **mesma sessão de shell**, como o utilizador da aplicação: as variáveis `S`, `B`, `T`, `TS` e
`MF` são definidas num passo e usadas nos seguintes. Variáveis de base:

```bash
APP=/home/laguna/laguna-novo; WT=/home/laguna/limpeza-688d9b2; COPIA=/home/laguna/limpeza-copia
```

### Fase 0 — Preparar (não altera dados)

1. Worktree fixado e dependências:
   ```bash
   cd "$APP" && git fetch origin claude/vibrant-fermat-pmw384 && git worktree add --detach "$WT" 688d9b214b7f9560f951352e640fb5ec4dd69174
   ```
   ```bash
   cd "$WT" && npm ci --no-audit --no-fund && git rev-parse HEAD && sha256sum scripts/reset-operational-data.ts
   ```
   O resultado esperado é `688d9b214b7f…` e `c834bff3b46c6eb988ca1325c284f64f504d204284551dbf43da503b3c30756d`.
2. Invólucro (fixado pelo commit indicado na resposta e conferido pelo sha256):
   ```bash
   git -C "$APP" show c26d0965c50d707bf6acff7d1833b486a6aa1d14:scripts/limpeza-env.sh > /home/laguna/limpeza-env.sh && sha256sum /home/laguna/limpeza-env.sh   # esperado: 80e5bfef0763a8883e2fa0aed1a786c0fe413feaa4b1414fb2bc229d7cae05c3
   ```
3. Configuração que o processo usa (mostra só os **nomes**, sem valores):
   ```bash
   pm2 describe laguna-novo | grep -E 'status|exec cwd|script path'
   ```
   ```bash
   pm2 env "$(pm2 id laguna-novo | tr -dc '0-9')" | grep -oE '^(DATABASE_URL|STORAGE_DIR|QUOTA_AUTO_EMISSION|PORT)='
   ```
   Se o PM2 definir `DATABASE_URL`, `STORAGE_DIR` ou `QUOTA_AUTO_EMISSION`, **parar**: o `.env` não é o que a aplicação
   usa e o plano tem de ser ajustado.
4. `STORAGE_DIR` absoluto (troca `PCWD` pelo `exec cwd` do passo 3):
   ```bash
   source /home/laguna/limpeza-env.sh; PCWD=/home/laguna/laguna-novo; S=$(storage_abs "$APP/.env" "$PCWD"); echo "$S"; find "$S" -type f | wc -l
   ```
5. Onde corre o cron de `emit-due`:
   ```bash
   crontab -l 2>/dev/null | grep -n 'emit-due'; ls /etc/cron.d 2>/dev/null; grep -rln 'emit-due' /etc/crontab /etc/cron.d 2>/dev/null; systemctl list-timers --all 2>/dev/null | grep -iE 'laguna|quota'
   ```
   - Se aparecer em `crontab -l`, usar os comandos de pausa e reposição das fases 2 e 3.
   - Se estiver configurado no painel da Hostinger (Cron Jobs), em `/etc/cron.d` ou num temporizador `systemd`,
     pausar aí e indicar-me onde está.

### Fase 1 — Validar numa cópia isolada da produção (não toca na produção)

1. Cópia de segurança e verificação:
   ```bash
   cd "$APP" && npm run db:backup && B=$(ls -t "$APP"/backups/laguna-*.sql.gz | head -1) && gunzip -t "$B" && zcat "$B" | tail -1 && zcat "$B" | grep -c '^CREATE TABLE' && echo "$B"
   ```
2. Base isolada `laguna_copia_reset`: criar no painel ou com um utilizador com permissão, com um utilizador próprio
   **só** com acesso a ela. Depois restaurar a cópia:
   ```bash
   gunzip -c "$B" | mysql -h 127.0.0.1 -u <utilizador_copia> -p laguna_copia_reset
   ```
3. Armazenamento próprio:
   ```bash
   mkdir -p "$COPIA" && cp -a "$S" "$COPIA/storage" && echo "origem $(find "$S" -type f | wc -l) · cópia $(find "$COPIA/storage" -type f | wc -l)"
   ```
4. Configuração da cópia (sem SMTP, com emissão desligada; a palavra-passe é lida sem eco):
   ```bash
   grep -vE '^(DATABASE_URL|STORAGE_DIR|QUOTA_AUTO_EMISSION|SMTP_[A-Z_]*|APP_URL|PORT)=' "$APP/.env" > "$COPIA/copia.env" && chmod 600 "$COPIA/copia.env"
   ```
   ```bash
   read -rs -p 'Palavra-passe da base de cópia: ' P; echo; printf 'DATABASE_URL="mysql://<utilizador_copia>:%s@127.0.0.1:3306/laguna_copia_reset"\nSTORAGE_DIR=%s\nQUOTA_AUTO_EMISSION=off\nSMTP_HOST=\nAPP_URL=http://127.0.0.1:3299\n' "$(P="$P" node -p 'encodeURIComponent(process.env.P)')" "$COPIA/storage" >> "$COPIA/copia.env"; unset P
   ```
5. Simulação, execução e ficheiros na cópia (os mesmos grupos):
   ```bash
   source /home/laguna/limpeza-env.sh; limpeza "$COPIA/copia.env" "$COPIA/storage" --remove-user="$REMOVE_USER" --clear="$GROUPS_CLEAR"
   ```
   ```bash
   limpeza "$COPIA/copia.env" "$COPIA/storage" --remove-user="$REMOVE_USER" --clear="$GROUPS_CLEAR" --execute --confirm-db=laguna_copia_reset
   ```
   ```bash
   MF=$(ls -t "$WT"/backups/reset-files-*.json | head -1); echo "$MF"; limpeza "$COPIA/copia.env" "$COPIA/storage" --move-files="$MF" --execute
   ```
6. Portal temporário ligado só à cópia (porta 3299) e testes:
   ```bash
   cd "$WT" && env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 DOTENV_CONFIG_PATH="$COPIA/copia.env" node -r dotenv/config node_modules/next/dist/bin/next build
   ```
   ```bash
   (cd "$WT" && env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 NODE_ENV=production DOTENV_CONFIG_PATH="$COPIA/copia.env" nohup node -r dotenv/config node_modules/next/dist/bin/next start -p 3299 > "$COPIA/portal.log" 2>&1 &) ; sleep 8
   ```
   ```bash
   cd "$WT" && env -i PATH="$PATH" HOME="$HOME" LANG=C.UTF-8 DOTENV_CONFIG_PATH="$COPIA/copia.env" RESET_TEST_COPY=1 REMOVED_EMAIL="$REMOVE_USER" BASE_URL=http://127.0.0.1:3299 node_modules/.bin/tsx --tsconfig tsconfig.json tests/reset-copia.test.ts
   ```
   ```bash
   pkill -f 'next start -p 3299'
   ```
7. Enviar-me as saídas dos passos 5 e 6. Mostram o nome da base, as contagens, os grupos, o manifesto, a quarentena
   e os testes.

### Fase 2 — Produção (só depois da aprovação explícita)

1. Simulação em produção (portal a funcionar; não grava nada). A linha `Base:` tem de mostrar a base de produção e o
   `STORAGE_DIR` de 0.4:
   ```bash
   source /home/laguna/limpeza-env.sh; limpeza "$APP/.env" "$S" --remove-user="$REMOVE_USER" --clear="$GROUPS_CLEAR"
   ```
2. Janela de manutenção: pausar o cron (guardando o crontab) e parar o portal:
   ```bash
   TS=$(date +%Y%m%d-%H%M%S); crontab -l > "/home/laguna/crontab.antes-limpeza-$TS" && sed '/emit-due/ s/^\([^#]\)/#PAUSA-LIMPEZA# \1/' "/home/laguna/crontab.antes-limpeza-$TS" | crontab - && crontab -l | grep -n 'emit-due'
   ```
   ```bash
   pm2 stop laguna-novo
   ```
3. Cópias de segurança verificadas:
   ```bash
   cd "$APP" && npm run db:backup && B=$(ls -t "$APP"/backups/laguna-*.sql.gz | head -1) && gunzip -t "$B" && zcat "$B" | tail -1 && zcat "$B" | grep -c '^CREATE TABLE' && echo "BASE: $B"
   ```
   ```bash
   T="$APP/backups/storage-$TS.tar.gz"; tar -czf "$T" -C "$(dirname "$S")" "$(basename "$S")" && echo "STORAGE: $T · $(tar -tzf "$T" | grep -vc '/$') ficheiros · origem $(find "$S" -type f | wc -l)"
   ```
4. `QUOTA_AUTO_EMISSION=off` (cópia do `.env` antes da alteração):
   ```bash
   cd "$APP" && cp -p .env ".env.antes-limpeza-$TS" && if grep -q '^QUOTA_AUTO_EMISSION=' .env; then sed -i 's/^QUOTA_AUTO_EMISSION=.*/QUOTA_AUTO_EMISSION=off/' .env; else printf '\nQUOTA_AUTO_EMISSION=off\n' >> .env; fi; grep -n '^QUOTA_AUTO_EMISSION=' .env
   ```
5. Execução (troca `<base>` pelo nome mostrado em 2.1) e ficheiros:
   ```bash
   limpeza "$APP/.env" "$S" --remove-user="$REMOVE_USER" --clear="$GROUPS_CLEAR" --execute --confirm-db=<base>
   ```
   ```bash
   MF=$(ls -t "$WT"/backups/reset-files-*.json | head -1); echo "MANIFESTO: $MF"; limpeza "$APP/.env" "$S" --move-files="$MF"
   ```
   ```bash
   limpeza "$APP/.env" "$S" --move-files="$MF" --execute
   ```
6. Arrancar e verificar (troca `<porta>` pela do processo):
   ```bash
   pm2 start laguna-novo && sleep 5 && curl -s http://127.0.0.1:<porta>/api/health; echo; curl -s https://residenciallaguna.ao/api/health
   ```
7. Registar a localização das cópias:
   ```bash
   printf 'base: %s\nstorage: %s\n.env: %s\ncrontab: %s\nmanifesto: %s\n' "$B" "$T" "$APP/.env.antes-limpeza-$TS" "/home/laguna/crontab.antes-limpeza-$TS" "$MF" | tee "$WT/backups/COPIAS-$TS.txt"
   ```

### Fase 3 — Reactivação, depois do recadastro conferido

Ao ser reactivada, a emissão cria logo as quotas do trimestre corrente para todas as fracções activas.

```bash
cd "$APP" && o=$(grep '^QUOTA_AUTO_EMISSION=' ".env.antes-limpeza-$TS" | tail -1); if [ -n "$o" ]; then sed -i "s/^QUOTA_AUTO_EMISSION=.*/$o/" .env; else sed -i '/^QUOTA_AUTO_EMISSION=off$/d' .env; fi; grep -n '^QUOTA_AUTO_EMISSION=' .env
```
```bash
crontab "/home/laguna/crontab.antes-limpeza-$TS" && crontab -l | grep -n 'emit-due'
```
```bash
pm2 restart laguna-novo
```

### Limpeza final do ensaio

A cópia contém dados pessoais da produção. Depois da aprovação:
- apagar a base `laguna_copia_reset`;
- apagar a pasta da cópia com `rm -rf "$COPIA"`;
- guardar os relatórios com `cp -a "$WT/backups" /home/laguna/limpeza-relatorios`;
- remover o worktree com `git -C "$APP" worktree remove "$WT"`.

## Recuperação

- **Base:**
  1. `pm2 stop laguna-novo`;
  2. `gunzip -c "$B" | mysql -h 127.0.0.1 -u <utilizador> -p <base>`;
  3. `npm run db:status`;
  4. `pm2 start laguna-novo`.
- **Ficheiros:**
  - copiar de volta a quarentena com `cp -an "$S"-removidos-<data>/. "$S"/`;
  - ou extrair a cópia completa com `tar -xzf "$T" -C "$(dirname "$S")"`.
- **Configuração:**
  - `cp -p "$APP/.env.antes-limpeza-$TS" "$APP/.env"`;
  - `crontab "/home/laguna/crontab.antes-limpeza-$TS"`.
