/**
 * LIMPEZA DOS DADOS OPERACIONAIS E CADASTRAIS para um novo cadastro do condomínio.
 * Preserva o site público, as contas de utilizador (excepto a indicada), as migrações e a configuração técnica.
 *
 * Por omissão corre em SIMULAÇÃO: executa todas as eliminações numa transacção e anula-a no fim (ROLLBACK), por
 * isso as contagens do relatório são as reais e nada é gravado. A execução exige --execute e a confirmação
 * explícita do nome da base (--confirm-db).
 *
 *   npm run db:reset-operational -- --remove-user=<email>                         # simulação (não grava)
 *   npm run db:reset-operational -- --remove-user=<email> --clear=comunicacao     # simulação com um grupo opcional
 *   npm run db:reset-operational -- --remove-user=<email> --execute --confirm-db=<nome-da-base>
 *   npm run db:reset-operational -- --move-files=backups/reset-files-<data>.json            # simulação dos ficheiros
 *   npm run db:reset-operational -- --move-files=backups/reset-files-<data>.json --execute  # move para quarentena
 *
 * Regras:
 *  - DELETE em transacção, filhos antes dos pais (ordem das chaves estrangeiras). Sem TRUNCATE, sem desactivar
 *    chaves estrangeiras e sem depender de cascatas: as sessões e convites da conta removida, as linhas das folhas
 *    e os vínculos das contas a moradores são tratados por instruções explícitas.
 *  - A conta a remover é identificada por correspondência EXACTA do e-mail e tem de existir exactamente uma.
 *  - Ficheiros: os registos de ficheiros operacionais são apagados na transacção; os ficheiros físicos são movidos
 *    depois, num passo separado (--move-files), para uma pasta de quarentena FORA do STORAGE_DIR. Nunca é movido um
 *    ficheiro da categoria "site" nem um ficheiro referido por conteúdo preservado.
 *  - Grupos com decisão pendente (comunicações, fornecedores, orçamento, trabalhadores, elevadores, auditoria)
 *    ficam preservados, salvo indicação em --clear=<grupo,…>.
 *  - Nada é escrito em ficheiros versionados: os relatórios ficam em backups/ (fora do Git).
 */
import "dotenv/config";
import { mkdir, readFile, rename, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { createPrisma, poolConfig, type Tx } from "@/server/db";

type Step = { table: string; label: string; sql: string; params?: unknown[] };
type Group = { key: string; title: string; optional: boolean; tables: string[] };

const args = process.argv.slice(2);
const flag = (name: string) => args.includes(`--${name}`);
const opt = (name: string) => args.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3);

/** Grupos de tabelas: obrigatórios (pedido de limpeza) e opcionais (decisão pendente — preservados por omissão). */
const GROUPS: Group[] = [
  { key: "cadastro", title: "Blocos, fracções, proprietários, moradores, inquilinos e ocupações", optional: false, tables: ["active_holder_slots", "fraction_holders", "parties", "occupancies", "residents", "apartments", "blocks"] },
  { key: "pedidos", title: "Pedidos de acesso", optional: false, tables: ["access_requests"] },
  { key: "financeiro", title: "Quotas, pagamentos, comprovativos, lembretes, encargos, receitas e despesas", optional: false, tables: ["payments", "pending_payment_slots", "quota_reminders", "quotas", "charges", "revenues", "expenses"] },
  { key: "desocupacao", title: "Processos de desocupação (contas correntes de saída)", optional: false, tables: ["active_moveouts", "move_outs"] },
  { key: "folhas", title: "Folhas salariais", optional: false, tables: ["payroll_lines", "payroll_sheets"] },
  { key: "reservas", title: "Reservas do salão", optional: false, tables: ["reservation_slots", "reservations"] },
  { key: "visitas", title: "Visitas, registos de portaria e acessos", optional: false, tables: ["visit_checks", "visits", "access_logs"] },
  { key: "declaracoes", title: "Declarações emitidas e pedidos", optional: false, tables: ["declarations"] },
  { key: "operacao", title: "Notificações, ocorrências, tarefas operacionais e registos de importação/execuções agendadas", optional: false, tables: ["notifications", "occurrences", "ops_tasks", "import_runs", "scheduled_runs"] },
  { key: "comunicacao", title: "Circulares, avisos internos e documentos do condomínio", optional: true, tables: ["circulars", "notices", "documents"] },
  { key: "fornecedores", title: "Fornecedores", optional: true, tables: ["suppliers"] },
  { key: "orcamento", title: "Orçamentos, rubricas e execução orçamental", optional: true, tables: ["budget_executions", "budget_lines", "budgets"] },
  { key: "trabalhadores", title: "Cadastro de trabalhadores (Gestão de Pessoal)", optional: true, tables: ["staff_workers"] },
  { key: "elevadores", title: "Elevadores (por código de bloco)", optional: true, tables: ["elevators"] },
  { key: "auditoria", title: "Auditoria operacional (histórico de acções)", optional: true, tables: ["audit_entries", "action_log"] },
];

/** Tabelas sempre preservadas (com o motivo). */
const PRESERVED: Record<string, string> = {
  _prisma_migrations: "histórico de migrações",
  app_meta: "configuração técnica (só a versão dos dados é incrementada, para os navegadores recarregarem)",
  condo_settings: "configuração (valores das quotas, prazos, taxa de reserva)",
  users: "contas de utilizador (excepto a conta indicada; vínculos a moradores retirados)",
  auth_sessions: "sessões das contas preservadas (as da conta removida são apagadas)",
  auth_tokens: "convites e ligações das contas preservadas (os da conta removida são apagados)",
  login_attempts: "segurança de acesso (as tentativas da conta removida são apagadas)",
  user_audit_log: "histórico da gestão de utilizadores (nomes históricos mantidos)",
  site_pages: "conteúdo do site público (rascunhos e versões publicadas)",
  site_page_revisions: "histórico de versões do site",
  stored_files: "ficheiros do site, assinaturas das contas preservadas e ficheiros referidos por conteúdo preservado",
  signatures: "assinaturas das contas preservadas",
  declaration_types: "dados de referência (modelos de declaração)",
  expense_classes: "dados de referência (famílias e subfamílias de despesa)",
  staff_teams: "dados de referência (equipas)",
  halls: "dados de referência (salão de festas)",
};

const FILE_ID = /fil_[A-Za-z0-9_-]{16}/g;

function target() {
  const c = poolConfig();
  return { host: c.host, port: c.port, database: c.database, nodeEnv: process.env.NODE_ENV ?? "(não definido)", storageDir: path.resolve(process.env.STORAGE_DIR ?? path.join(process.cwd(), "storage")) };
}

const stamp = () => new Date().toISOString().replace(/[-:]/g, "").replace("T", "-").slice(0, 15);

async function countAll(tx: Tx | ReturnType<typeof createPrisma>, tables: string[]) {
  const out: Record<string, number> = {};
  for (const t of tables) {
    const r = (await tx.$queryRawUnsafe(`SELECT COUNT(*) AS n FROM \`${t}\``)) as { n: bigint | number }[];
    out[t] = Number(r[0].n);
  }
  return out;
}

async function listTables(db: ReturnType<typeof createPrisma>) {
  const r = (await db.$queryRawUnsafe("SELECT TABLE_NAME AS t FROM information_schema.TABLES WHERE TABLE_SCHEMA = DATABASE() AND TABLE_TYPE = 'BASE TABLE' ORDER BY TABLE_NAME")) as { t: string }[];
  return r.map((x) => x.t);
}

const SIG_ID = /sig_[A-Za-z0-9_-]{16}/g;
// registos de histórico não seguram ficheiros (só mencionam identificadores); o conteúdo servido sim
const NOT_CONTENT = new Set(["stored_files", "signatures", "_prisma_migrations", "auth_sessions", "auth_tokens", "login_attempts", "audit_entries", "action_log", "user_audit_log", "import_runs", "scheduled_runs"]);

/**
 * Identificadores de ficheiros (fil_…) e de assinaturas (sig_…) referidos por conteúdo que fica preservado:
 * percorre todas as colunas de texto das tabelas que não são esvaziadas (site, circulares, documentos, …).
 */
async function referencedIds(tx: Tx, keepTables: string[]) {
  const files = new Set<string>();
  const sigs = new Set<string>();
  const cols = (await tx.$queryRawUnsafe("SELECT TABLE_NAME AS t, COLUMN_NAME AS c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA = DATABASE() AND DATA_TYPE IN ('char','varchar','text','mediumtext','longtext','tinytext')")) as { t: string; c: string }[];
  for (const t of keepTables) {
    if (NOT_CONTENT.has(t)) continue;
    const names = cols.filter((c) => c.t === t).map((c) => c.c);
    if (!names.length) continue;
    const rows = (await tx.$queryRawUnsafe(`SELECT CONCAT_WS(' ', ${names.map((c) => `\`${c}\``).join(", ")}) AS v FROM \`${t}\``)) as { v: string | null }[];
    for (const r of rows) {
      const v = String(r.v ?? "");
      for (const m of v.matchAll(FILE_ID)) files.add(m[0]);
      for (const m of v.matchAll(SIG_ID)) sigs.add(m[0]);
    }
  }
  return { files, sigs };
}

async function audit(db: ReturnType<typeof createPrisma>, email: string) {
  const exact = (await db.$queryRawUnsafe("SELECT id, role, status FROM users WHERE email = ? COLLATE utf8mb4_bin", email)) as { id: string; role: string; status: string }[];
  const similar = Number(((await db.$queryRawUnsafe("SELECT COUNT(*) AS n FROM users WHERE LOWER(TRIM(email)) = LOWER(TRIM(?))", email)) as { n: bigint }[])[0].n);
  const uid = exact[0]?.id ?? "__nenhum__";
  const q = async (sql: string, ...p: unknown[]) => Number(((await db.$queryRawUnsafe(sql, ...p)) as { n: bigint }[])[0].n);
  const nameRow = (await db.$queryRawUnsafe("SELECT name FROM users WHERE id = ?", uid)) as { name: string }[];
  const name = nameRow[0]?.name ?? "__nenhum__";
  const deps = {
    sessoes: await q("SELECT COUNT(*) AS n FROM auth_sessions WHERE userId = ?", uid),
    convites_e_ligacoes: await q("SELECT COUNT(*) AS n FROM auth_tokens WHERE userId = ?", uid),
    tentativas_de_acesso: await q("SELECT COUNT(*) AS n FROM login_attempts WHERE userId = ? OR email = ?", uid, email),
    assinaturas: await q("SELECT COUNT(*) AS n FROM signatures WHERE userId = ?", uid),
    ficheiros_proprios: await q("SELECT COUNT(*) AS n FROM stored_files WHERE ownerUserId = ?", uid),
    ficheiros_do_site_carregados: await q("SELECT COUNT(*) AS n FROM stored_files WHERE ownerUserId = ? AND category = 'site'", uid),
    site_rascunho_ou_publicacao_por_nome: await q("SELECT COUNT(*) AS n FROM site_pages WHERE draftBy = ? OR publishedBy = ?", name, name),
    site_versoes: await q("SELECT COUNT(*) AS n FROM site_page_revisions WHERE byUserId = ? OR `by` = ?", uid, name),
    contas_criadas_por_ela: await q("SELECT COUNT(*) AS n FROM users WHERE createdBy = ?", uid),
    convites_criados_para_outros: await q("SELECT COUNT(*) AS n FROM auth_tokens WHERE createdBy = ? AND userId <> ?", uid, uid),
    historico_gestao_utilizadores: await q("SELECT COUNT(*) AS n FROM user_audit_log WHERE actorId = ? OR targetId = ?", uid, uid),
    familias_de_despesa_criadas: await q("SELECT COUNT(*) AS n FROM expense_classes WHERE createdBy = ?", name),
    circulares_como_autora: await q("SELECT COUNT(*) AS n FROM circulars WHERE author = ?", name),
    documentos_carregados: await q("SELECT COUNT(*) AS n FROM documents WHERE uploadedBy = ?", name),
  };
  const linked = (await db.$queryRawUnsafe("SELECT role, COUNT(*) AS n FROM users WHERE (residentId IS NOT NULL OR apartmentId IS NOT NULL OR block IS NOT NULL) AND id <> ? GROUP BY role", uid)) as { role: string; n: bigint }[];
  const users = (await db.$queryRawUnsafe("SELECT role, status, COUNT(*) AS n FROM users GROUP BY role, status ORDER BY role")) as { role: string; status: string; n: bigint }[];
  const files = (await db.$queryRawUnsafe("SELECT COALESCE(category, '(sem categoria)') AS c, COUNT(*) AS n FROM stored_files GROUP BY category")) as { c: string; n: bigint }[];
  const lastRun = (await db.$queryRawUnsafe("SELECT job, `trigger`, status, startedAt FROM scheduled_runs ORDER BY startedAt DESC LIMIT 1")) as Record<string, unknown>[];
  return {
    account: { exactMatches: exact.length, caseInsensitiveMatches: similar, role: exact[0]?.role, status: exact[0]?.status },
    deps,
    linkedUsers: linked.map((l) => ({ role: l.role, n: Number(l.n) })),
    users: users.map((u) => ({ role: u.role, status: u.status, n: Number(u.n) })),
    files: files.map((f) => ({ category: f.c, n: Number(f.n) })),
    repopulation: {
      QUOTA_AUTO_EMISSION: process.env.QUOTA_AUTO_EMISSION ?? "(não definido — activo em produção)",
      lastScheduledRun: lastRun[0] ? { ...lastRun[0], startedAt: String(lastRun[0].startedAt) } : null,
    },
    _uid: uid,
  };
}

/** Plano de instruções, pela ordem das chaves estrangeiras. */
function buildSteps(clear: Set<string>, uid: string, email: string): Step[] {
  const on = (g: string) => !GROUPS.find((x) => x.key === g)!.optional || clear.has(g);
  const del = (table: string, label: string, where = "", params: unknown[] = []): Step => ({ table, label, sql: `DELETE FROM \`${table}\`${where ? ` WHERE ${where}` : ""}`, params });
  const s: Step[] = [];
  // folhas: linhas antes das folhas (sem depender do ON DELETE CASCADE)
  s.push(del("payroll_lines", "linhas das folhas salariais"), del("payroll_sheets", "folhas salariais"));
  if (on("trabalhadores")) s.push(del("staff_workers", "trabalhadores"));
  // visitas
  s.push(del("visit_checks", "registos de portaria das visitas"), del("visits", "visitas"), del("access_logs", "registos de acessos"));
  // financeiro: pagamentos antes das quotas
  s.push(del("pending_payment_slots", "marcadores de pagamentos pendentes"), del("payments", "pagamentos"), del("quota_reminders", "lembretes de quotas"), del("quotas", "quotas"));
  s.push(del("charges", "encargos"), del("active_moveouts", "marcadores de desocupação activa"), del("move_outs", "processos de desocupação"));
  s.push(del("reservation_slots", "marcadores de reservas"), del("reservations", "reservas"));
  s.push(del("revenues", "receitas"), del("expenses", "despesas"));
  if (on("orcamento")) s.push(del("budget_executions", "execução orçamental"), del("budget_lines", "rubricas do orçamento"), del("budgets", "orçamentos"));
  s.push(del("declarations", "declarações"), del("access_requests", "pedidos de acesso"));
  // cadastro: titulares e ocupações antes das fracções; contas preservadas perdem só o vínculo
  s.push(del("active_holder_slots", "marcadores de titulares activos"), del("fraction_holders", "titulares das fracções"), del("parties", "proprietários e inquilinos"), del("occupancies", "ocupações"));
  s.push({ table: "users", label: "contas: retirar vínculo a morador/fracção (antes de apagar moradores; sem depender do ON DELETE SET NULL)", sql: "UPDATE `users` SET residentId = NULL, apartmentId = NULL, `block` = NULL WHERE residentId IS NOT NULL OR apartmentId IS NOT NULL OR `block` IS NOT NULL" });
  s.push(del("residents", "moradores"), del("apartments", "fracções"), del("blocks", "blocos"));
  if (on("elevadores")) s.push(del("elevators", "elevadores"));
  if (on("fornecedores")) s.push(del("suppliers", "fornecedores"));
  if (on("comunicacao")) s.push(del("circulars", "circulares"), del("notices", "avisos internos"), del("documents", "documentos do condomínio"));
  s.push(del("notifications", "notificações"), del("occurrences", "ocorrências"), del("ops_tasks", "tarefas operacionais"), del("import_runs", "registos de importação"), del("scheduled_runs", "execuções agendadas"));
  if (on("auditoria")) s.push(del("audit_entries", "auditoria operacional"), del("action_log", "registo de acções"));
  // conta removida: dependências explícitas e depois a conta (correspondência exacta do e-mail)
  s.push(del("auth_sessions", "sessões da conta removida", "userId = ?", [uid]));
  s.push(del("auth_tokens", "convites e ligações da conta removida", "userId = ?", [uid]));
  s.push(del("login_attempts", "tentativas de acesso da conta removida", "userId = ? OR email = ?", [uid, email]));
  s.push(del("users", "conta removida", "id = ? AND email = ? COLLATE utf8mb4_bin", [uid, email]));
  return s;
}

class Rollback extends Error {}

async function runReset() {
  const email = opt("remove-user");
  if (!email) throw new Error("Indique a conta a remover: --remove-user=<email> (correspondência exacta).");
  const execute = flag("execute");
  const clear = new Set((opt("clear") ?? "").split(",").map((x) => x.trim()).filter(Boolean));
  const unknown = [...clear].filter((k) => !GROUPS.some((g) => g.key === k && g.optional));
  if (unknown.length) throw new Error(`Grupo opcional desconhecido: ${unknown.join(", ")}. Opcionais: ${GROUPS.filter((g) => g.optional).map((g) => g.key).join(", ")}`);
  const t = target();
  if (execute && opt("confirm-db") !== t.database) throw new Error(`Execução recusada: indique --confirm-db=${t.database} para confirmar a base de destino.`);

  const db = createPrisma();
  const tables = await listTables(db);
  const a = await audit(db, email);
  if (a.account.exactMatches !== 1) throw new Error(`O e-mail indicado identifica ${a.account.exactMatches} conta(s) (esperado: exactamente 1). Nada foi alterado.`);
  if (a.account.caseInsensitiveMatches !== 1) throw new Error(`Há ${a.account.caseInsensitiveMatches} contas com e-mail equivalente (maiúsculas/espaços). Rever antes de continuar.`);
  const uid = a._uid;
  const before = await countAll(db, tables);
  const steps = buildSteps(clear, uid, email);
  const keepTables = tables.filter((tb) => !steps.some((s) => s.table === tb && s.sql.startsWith("DELETE") && !s.sql.includes("WHERE")));

  const results: { label: string; table: string; rows: number }[] = [];
  let after: Record<string, number> = {};
  let fileManifest: { id: string; storagePath: string; category: string | null }[] = [];
  let filesKept: Record<string, number> = {};
  const started = Date.now();
  try {
    await db.$transaction(
      async (tx) => {
        // trinco do motor (mesmo que as acções do portal): impede escritas concorrentes durante a limpeza
        await tx.$queryRawUnsafe("SELECT dataVersion FROM app_meta WHERE id = 1 FOR UPDATE");
        for (const st of steps) results.push({ label: st.label, table: st.table, rows: Number(await tx.$executeRawUnsafe(st.sql, ...(st.params ?? []))) });
        // ficheiros: preserva site, assinaturas mantidas e os ficheiros referidos por conteúdo preservado
        const refs = await referencedIds(tx, keepTables);
        // assinaturas da conta removida: revogadas (não apagadas) se conteúdo preservado as referir; senão apagadas
        const sigs = (await tx.$queryRawUnsafe("SELECT id, fileId FROM signatures WHERE userId = ?", uid)) as { id: string; fileId: string }[];
        let sigDeleted = 0;
        let sigRevoked = 0;
        for (const sg of sigs) {
          if (refs.sigs.has(sg.id) || refs.files.has(sg.fileId)) {
            sigRevoked += Number(await tx.$executeRawUnsafe("UPDATE signatures SET active = 0, revokedAt = COALESCE(revokedAt, NOW(3)), useForReceipts = 0, useForCirculars = 0 WHERE id = ?", sg.id));
          } else sigDeleted += Number(await tx.$executeRawUnsafe("DELETE FROM signatures WHERE id = ?", sg.id));
        }
        results.push({ label: "assinaturas da conta removida (apagadas)", table: "signatures", rows: sigDeleted }, { label: "assinaturas da conta removida (revogadas: referidas por conteúdo preservado)", table: "signatures", rows: sigRevoked });
        // ficheiros das assinaturas que ficam (contas preservadas e revogadas acima) mantêm-se
        const keptSigFiles = new Set(((await tx.$queryRawUnsafe("SELECT fileId FROM signatures")) as { fileId: string }[]).map((r) => r.fileId));
        const files = (await tx.$queryRawUnsafe("SELECT id, storagePath, category FROM stored_files")) as { id: string; storagePath: string; category: string | null }[];
        const remove = files.filter((f) => f.category !== "site" && !refs.files.has(f.id) && !keptSigFiles.has(f.id));
        let removedRows = 0;
        for (let i = 0; i < remove.length; i += 500) {
          const chunk = remove.slice(i, i + 500).map((f) => f.id);
          removedRows += Number(await tx.$executeRawUnsafe(`DELETE FROM stored_files WHERE id IN (${chunk.map(() => "?").join(",")}) AND (category IS NULL OR category <> 'site')`, ...chunk));
        }
        results.push({ label: "registos de ficheiros operacionais", table: "stored_files", rows: removedRows });
        fileManifest = remove.map((f) => ({ id: f.id, storagePath: f.storagePath, category: f.category }));
        const keptRows = (await tx.$queryRawUnsafe("SELECT COALESCE(category, '(sem categoria)') AS c, COUNT(*) AS n FROM stored_files GROUP BY category")) as { c: string; n: bigint }[];
        filesKept = Object.fromEntries(keptRows.map((r) => [r.c, Number(r.n)]));
        // os navegadores com o portal aberto recarregam o estado
        results.push({ label: "versão dos dados (app_meta)", table: "app_meta", rows: Number(await tx.$executeRawUnsafe("UPDATE app_meta SET dataVersion = dataVersion + 1 WHERE id = 1")) });
        after = await countAll(tx, tables);
        // verificações antes de confirmar
        const sitePages = after.site_pages === before.site_pages && after.site_page_revisions === before.site_page_revisions;
        const siteFiles = Number(((await tx.$queryRawUnsafe("SELECT COUNT(*) AS n FROM stored_files WHERE category = 'site'")) as { n: bigint }[])[0].n) === (a.files.find((f) => f.category === "site")?.n ?? 0);
        const usersOk = after.users === before.users - 1;
        if (!sitePages || !siteFiles || !usersOk) throw new Error(`Verificação falhou (site: ${sitePages}, ficheiros do site: ${siteFiles}, contas: ${usersOk}). Transacção anulada.`);
        if (!execute) throw new Rollback("simulação");
      },
      { timeout: 10 * 60_000, maxWait: 30_000 },
    );
  } catch (e) {
    if (!(e instanceof Rollback)) throw e;
  }

  const ts = stamp();
  await mkdir("backups", { recursive: true });
  const manifestPath = path.join("backups", `reset-files-${ts}.json`);
  if (execute) await writeFile(manifestPath, JSON.stringify({ storageDir: t.storageDir, database: t.database, createdAt: new Date().toISOString(), files: fileManifest }, null, 2), { mode: 0o600 });
  const report = {
    mode: execute ? "EXECUÇÃO (confirmada)" : "SIMULAÇÃO (transacção anulada — nada foi gravado)",
    target: t,
    durationMs: Date.now() - started,
    account: { email, ...a.account },
    removedAccountDependencies: a.deps,
    linkedUsersToUnlink: a.linkedUsers,
    usersByRole: a.users,
    repopulation: a.repopulation,
    optionalGroupsCleared: [...clear],
    optionalGroupsPreserved: GROUPS.filter((g) => g.optional && !clear.has(g.key)).map((g) => g.key),
    steps: results,
    files: { operationalRecordsRemoved: fileManifest.length, byCategory: fileManifest.reduce<Record<string, number>>((m, f) => ((m[f.category ?? "(sem categoria)"] = (m[f.category ?? "(sem categoria)"] ?? 0) + 1), m), {}), keptByCategory: filesKept, manifest: execute ? manifestPath : "(só na execução)" },
    tables: tables.map((tb) => ({
      table: tb,
      before: before[tb],
      after: after[tb],
      action: PRESERVED[tb] ? `preservar — ${PRESERVED[tb]}` : (GROUPS.find((g) => g.tables.includes(tb))?.optional && !clear.has(GROUPS.find((g) => g.tables.includes(tb))!.key)) ? `preservar (opcional «${GROUPS.find((g) => g.tables.includes(tb))!.key}», decisão pendente)` : GROUPS.find((g) => g.tables.includes(tb)) ? `limpar — ${GROUPS.find((g) => g.tables.includes(tb))!.title}` : "preservar (não classificada)",
    })),
  };
  const reportPath = path.join("backups", `reset-report-${ts}${execute ? "" : "-simulacao"}.json`);
  await writeFile(reportPath, JSON.stringify(report, null, 2), { mode: 0o600 });

  console.log(`\n${report.mode}`);
  console.log(`Base: ${t.database} @ ${t.host}:${t.port} · NODE_ENV=${t.nodeEnv} · STORAGE_DIR=${t.storageDir}`);
  console.log(`Conta a remover: ${email} — ${a.account.exactMatches} correspondência exacta (${a.account.role}, ${a.account.status})`);
  console.log("Dependências da conta:", Object.entries(a.deps).filter(([, n]) => n).map(([k, n]) => `${k}=${n}`).join(", ") || "nenhuma");
  console.log("Contas preservadas com vínculo a retirar:", a.linkedUsers.map((l) => `${l.role}=${l.n}`).join(", ") || "nenhuma");
  console.log(`Emissão automática: QUOTA_AUTO_EMISSION=${a.repopulation.QUOTA_AUTO_EMISSION}`);
  console.log(`Grupos opcionais preservados: ${report.optionalGroupsPreserved.join(", ") || "nenhum"} · limpos: ${[...clear].join(", ") || "nenhum"}`);
  console.log("\nTabela                    antes    depois  acção");
  for (const r of report.tables) console.log(`${r.table.padEnd(24)} ${String(r.before).padStart(7)} ${String(r.after ?? "—").padStart(9)}  ${r.action}`);
  console.log(`\nFicheiros operacionais a mover para quarentena: ${fileManifest.length} · ficheiros mantidos: ${JSON.stringify(filesKept)}`);
  console.log(`Relatório: ${reportPath}${execute ? `\nManifesto de ficheiros: ${manifestPath}` : ""}`);
  await db.$disconnect();
}

/** Passo separado: move os ficheiros físicos do manifesto para uma pasta de quarentena fora do STORAGE_DIR. */
async function runMoveFiles(manifestPath: string) {
  const execute = flag("execute");
  const m = JSON.parse(await readFile(manifestPath, "utf8")) as { storageDir: string; files: { id: string; storagePath: string; category: string | null }[] };
  const storageDir = target().storageDir;
  if (path.resolve(m.storageDir) !== storageDir) throw new Error(`O manifesto é de outro STORAGE_DIR (${m.storageDir}). Nada foi movido.`);
  const quarantine = `${storageDir.replace(/\/+$/, "")}-removidos-${stamp()}`;
  const db = createPrisma();
  const ids = m.files.map((f) => f.id);
  // dupla verificação: nenhum registo do manifesto pode existir ainda na base (ficheiros do site e preservados nunca entram)
  const still = ids.length ? ((await db.$queryRawUnsafe(`SELECT id FROM stored_files WHERE id IN (${ids.map(() => "?").join(",")})`, ...ids)) as { id: string }[]) : [];
  const siteRows = (await db.$queryRawUnsafe("SELECT CONCAT_WS(' ', draft, published) AS v FROM site_pages UNION ALL SELECT content FROM site_page_revisions")) as { v: string | null }[];
  const siteRefs = new Set(siteRows.flatMap((r) => [...String(r.v ?? "").matchAll(FILE_ID)].map((x) => x[0])));
  await db.$disconnect();
  let moved = 0;
  let missing = 0;
  const skipped: string[] = [];
  for (const f of m.files) {
    if (f.category === "site" || siteRefs.has(f.id) || still.some((s) => s.id === f.id)) {
      skipped.push(f.id);
      continue;
    }
    const src = path.join(storageDir, f.storagePath);
    if (!path.resolve(src).startsWith(storageDir + path.sep)) {
      skipped.push(f.id);
      continue;
    }
    const exists = await stat(src).then(() => true, () => false);
    if (!exists) {
      missing++;
      continue;
    }
    if (execute) {
      const dst = path.join(quarantine, f.storagePath);
      await mkdir(path.dirname(dst), { recursive: true });
      await rename(src, dst);
    }
    moved++;
  }
  console.log(`${execute ? "EXECUÇÃO" : "SIMULAÇÃO"} — ficheiros: ${moved} ${execute ? "movidos" : "a mover"} para ${quarantine} · ${missing} já inexistentes · ${skipped.length} recusados (site/referidos/ainda registados)`);
}

const mf = opt("move-files");
(mf ? runMoveFiles(mf) : runReset()).catch((e) => {
  console.error(`\nERRO: ${e instanceof Error ? e.message : String(e)}`);
  process.exit(1);
});
