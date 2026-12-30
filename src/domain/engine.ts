/**
 * MOTOR DE DOMÍNIO do Portal Residencial Laguna — partilhado entre cliente e servidor.
 *
 * Contém o estado de negócio (DemoData) e todas as acções com as regras e as verificações de
 * permissão (src/config/permissions.ts). No servidor, as acções são executadas dentro de uma
 * transacção MySQL com a sessão autenticada (fonte de verdade); no cliente, são executadas de forma
 * optimista para resposta imediata e depois confirmadas pelo servidor.
 *
 * As acções são síncronas e não dependem de React. A sessão, o gerador de identificadores e o
 * relógio são injectados por `runWithContext`.
 */
import type { FinanceAggregates } from "./finance-summary";
import type {
  Block,
  Session,
  AccessLog,
  Apartment,
  AuditEntry,
  Charge,
  Guest,
  Hall,
  MoveOut,
  MoveOutStatus,
  Occupancy,
  PaymentProof,
  Reservation,
  ReservationStatus,
  AppNotification,
  Circular,
  CondoDocument,
  CondoSettings,
  Elevator,
  ElevatorStatus,
  Expense,
  ExpenseClass,
  PaymentMethod,
  Supplier,
  GuestPresence,
  InternalNotice,
  Occurrence,
  OccurrenceEvent,
  OpsTask,
  Payment,
  Quota,
  Resident,
  Visit,
  VisitCheck,
} from "@/types";
import {
  BLOCKS,
  DEFAULT_SETTINGS,
  aptId,
  blockId,
  createManagementSeed,
  quotaDescription,
  quotaDueDate,
  seedAccessLogs,
  seedCirculars,
  seedDocuments,
  seedNotices,
  seedNotifications,
  seedVisitChecks,
  seedVisits,
} from "@/data/management";
import { seedElevators, seedExpenses, seedOccurrences, seedOpsTasks } from "@/data/operations";
import { createSeedMoveOuts, createSeedOccupancies, createSeedReservations, newChecklist, seedHalls } from "@/data/community";
import { computeAccount, quotaStatusFrom } from "@/lib/account";
import { can, PermissionError, type Permission } from "@/config/permissions";
import { currentYear, formatLongDatePT, parseQuarter, quarterOf, todayISO, uid } from "@/lib/utils";
import { circularTargets } from "@/lib/circular";
import { seedExpenseClasses } from "@/data/expense-classes";
import { isKz, netOf, roundKz, subKz } from "@/lib/money";
import { COMPETENCE_RE } from "@/domain/expense-maps";

export interface DemoData {
  settings: CondoSettings;
  blocks: Block[];
  apartments: Apartment[];
  residents: Resident[];
  quotas: Quota[];
  payments: Payment[];
  circulars: Circular[];
  notices: InternalNotice[];
  visits: Visit[];
  visitChecks: VisitCheck[];
  occurrences: Occurrence[];
  elevators: Elevator[];
  opsTasks: OpsTask[];
  expenses: Expense[];
  expenseClasses: ExpenseClass[];
  suppliers: Supplier[];
  accessLogs: AccessLog[];
  documents: CondoDocument[];
  notifications: AppNotification[];
  halls: Hall[];
  reservations: Reservation[];
  charges: Charge[];
  occupancies: Occupancy[];
  moveOuts: MoveOut[];
  audit: AuditEntry[];
  /** Só na projecção para perfis sem os módulos Quotas/Pagamentos: totais agrupados calculados no servidor. */
  financeSummary?: FinanceAggregates | null;
  /** Só na projecção para esses perfis: conta corrente dos processos de desocupação, calculada no servidor. */
  moveOutAccounts?: Record<string, MoveOutAccountView> | null;
}

/** Conta corrente de um processo de desocupação (consulta financeira), com os encargos do processo. */
export type MoveOutAccountView = ReturnType<typeof computeAccount> & { chargeList: Charge[] };

export const RESERVATION_CONFLICT_MSG = "Este salão já se encontra reservado para a data seleccionada. Por favor, escolha outra data disponível.";
/** Estados que ocupam a data de um salão (exclusividade por salão + data). */
export const BLOCKING_RESERVATION: ReservationStatus[] = ["pendente_pagamento", "em_validacao", "confirmada"];

export interface DemoActions {
  /** Cadastro de blocos: cria/edita/activa/desactiva (código único, sem alterar o código de um bloco com fracções). */
  saveBlock: (b: Block) => void;
  /** Elimina um bloco sem fracções associadas (os restantes só podem ser desactivados). */
  deleteBlock: (id: string) => void;
  saveApartment: (apt: Apartment) => void;
  deleteApartment: (id: string) => void;
  saveResident: (res: Resident) => void;
  deleteResident: (id: string) => void;
  updateSettings: (s: Partial<CondoSettings>) => void;
  /** Emite as quotas de um trimestre para todas as fracções activas ocupadas. Devolve o n.º emitido. */
  emitQuotas: (period: string) => number;
  submitPayment: (input: Omit<Payment, "id" | "status" | "submittedAt">) => Payment;
  /** Decisão ÚNICA sobre um comprovativo (Nelson, Saraiva ou José). Lança erro se já tiver sido decidido. */
  reviewPayment: (paymentId: string, decision: "aprovado" | "rejeitado", opts?: { note?: string; validatedAmount?: number }) => void;
  /** Gestor Financeiro: regista um pagamento recebido (ex.: numerário), já validado. */
  /**
   * Pagamento registado pela gestão em nome do morador (presencial, transferência, numerário…).
   * Comprovativo facultativo; `validate` aprova de imediato (com recibo) quando o perfil pode validar;
   * caso contrário fica Em Validação. `clientKey` impede duplicações por reenvio ou clique repetido.
   */
  registerPayment: (input: {
    quotaId: string;
    /** fracção seleccionada no formulário — o servidor confirma que a quota lhe pertence */
    apartmentId?: string;
    amount: number;
    method: Payment["method"];
    reference?: string;
    paidAt: string;
    note?: string;
    proof?: PaymentProof;
    validate?: boolean;
    clientKey?: string;
  }) => Payment;
  /**
   * Lança uma despesa. `competence` (AAAA-MM) é o mês do mapa; por omissão, o mês da data.
   * Fornecedor habitual (`supplierId`) ou ocasional (`supplierKind: "ocasional"` + nome/NIF manuais);
   * a família/subfamília é independente do tipo de fornecedor. `status: "paga"` regista o pagamento
   * já efectuado (data do pagamento obrigatória).
   */
  addExpense: (e: Omit<Expense, "id" | "period">) => Expense;
  updateExpense: (id: string, patch: Partial<Omit<Expense, "id" | "period" | "payments" | "paidAmount" | "history">>, note?: string) => void;
  /** Confirma a competência (AAAA-MM) de lançamentos anteriores indicados como "por rever". */
  confirmExpenseCompetence: (ids: string[], competence: string) => number;
  /** Cria ou altera uma família (sem parentId) ou subfamília de despesa. */
  saveExpenseClass: (c: Pick<ExpenseClass, "name"> & Partial<Pick<ExpenseClass, "id" | "parentId" | "legacyCategory" | "position">>) => ExpenseClass;
  setExpenseClassActive: (id: string, active: boolean) => void;
  approveExpense: (id: string) => void;
  payExpense: (id: string, p: { date: string; amount: number; method?: PaymentMethod; reference?: string }) => void;
  voidExpense: (id: string, reason: string) => void;
  deleteExpense: (id: string) => void;
  saveSupplier: (s: Supplier) => Supplier;
  archiveSupplier: (id: string, archived: boolean) => void;
  saveHall: (h: Hall) => void;
  requestReservation: (input: Pick<Reservation, "hallId" | "date" | "startTime" | "endTime" | "eventType" | "eventName" | "expectedGuests" | "guests" | "notes">, opts?: { waitlist?: boolean }) => Reservation;
  submitReservationPayment: (id: string, input: { reference: string; proof?: PaymentProof }) => void;
  reviewReservationPayment: (id: string, decision: "aprovado" | "rejeitado", note?: string) => void;
  cancelReservation: (id: string, reason?: string) => void;
  updateReservationGuests: (id: string, guests: Guest[]) => void;
  /** Expira reservas provisórias não pagas e promove pedidos em espera. Devolve o n.º expirado. */
  expireReservations: () => number;
  proposeCharge: (c: Pick<Charge, "apartmentId" | "description" | "justification" | "amount" | "moveOutId">) => void;
  decideCharge: (id: string, decision: "confirmado" | "anulado" | "pago") => void;
  requestMoveOut: (input: { plannedDate: string; reason?: string; contact: string; notes?: string }) => MoveOut;
  runFinancialCheck: (id: string, notes?: string) => void;
  saveOperationalCheck: (id: string, input: { checklist: MoveOut["operational"]["checklist"]; notes?: string; report?: MoveOut["operational"]["report"]; conclude?: boolean }) => void;
  authorizeMoveOut: (id: string, notes?: string) => void;
  completeMoveOut: (id: string) => void;
  cancelMoveOut: (id: string, reason?: string) => void;
  saveCircular: (c: Circular) => void;
  deleteCircular: (id: string) => void;
  saveNotice: (n: InternalNotice) => void;
  deleteNotice: (id: string) => void;
  saveVisit: (v: Visit) => void;
  cancelVisit: (id: string) => void;
  checkGuest: (visitId: string, guestId: string, type: "entrada" | "saida") => void;
  /** Gestor: cria/edita ocorrências. */
  saveOccurrence: (o: Occurrence) => void;
  /** Morador: submete uma ocorrência da sua fracção. */
  reportOccurrence: (o: Pick<Occurrence, "title" | "description" | "category" | "location" | "photos">) => Occurrence;
  /** Gestor: muda estado/atribuição/prioridade com registo no histórico. */
  updateOccurrence: (id: string, patch: Partial<Pick<Occurrence, "status" | "assignee" | "priority" | "resolution">>, note?: string) => void;
  /** Administrador ou Gestor: nota de supervisão/observação no histórico. */
  addOccurrenceNote: (id: string, text: string) => void;
  saveElevator: (e: Elevator) => void;
  deleteElevator: (id: string) => void;
  /** Gestor: muda o estado do elevador e regista o evento (avaria, intervenção, manutenção). */
  setElevatorStatus: (id: string, status: ElevatorStatus, input: { type: "avaria" | "intervencao" | "manutencao" | "estado"; description: string; createOccurrence?: boolean }) => void;
  saveOpsTask: (t: OpsTask) => void;
  deleteOpsTask: (id: string) => void;
  addDocument: (d: CondoDocument) => void;
  deleteDocument: (id: string) => void;
  markNotificationsRead: (ids: string[]) => void;
  resetDemo: () => void;
}

export function initialData(): DemoData {
  return {
    settings: DEFAULT_SETTINGS,
    ...createManagementSeed(DEFAULT_SETTINGS),
    blocks: BLOCKS.map((code) => ({ id: blockId(code), code, name: `Bloco ${code}`, active: true })),
    circulars: seedCirculars,
    notices: seedNotices,
    visits: seedVisits,
    visitChecks: seedVisitChecks,
    occurrences: seedOccurrences,
    elevators: seedElevators,
    opsTasks: seedOpsTasks,
    expenses: seedExpenses,
    expenseClasses: seedExpenseClasses,
    suppliers: [],
    accessLogs: seedAccessLogs,
    documents: seedDocuments,
    notifications: seedNotifications,
    halls: seedHalls,
    reservations: createSeedReservations(),
    charges: [],
    occupancies: [],
    moveOuts: [],
    audit: [],
  };
}

/** Estado vazio (antes de os dados serem carregados do servidor). */
export function emptyData(): DemoData {
  return {
    settings: DEFAULT_SETTINGS,
    blocks: [],
    apartments: [],
    residents: [],
    quotas: [],
    payments: [],
    circulars: [],
    notices: [],
    visits: [],
    visitChecks: [],
    occurrences: [],
    elevators: [],
    opsTasks: [],
    expenses: [],
    expenseClasses: [],
    suppliers: [],
    accessLogs: [],
    documents: [],
    notifications: [],
    halls: [],
    reservations: [],
    charges: [],
    occupancies: [],
    moveOuts: [],
    audit: [],
  };
}

/** Colecções do estado de negócio (todas as chaves de DemoData excepto `settings`). */
export const COLLECTIONS = [
  "blocks",
  "apartments",
  "residents",
  "quotas",
  "payments",
  "circulars",
  "notices",
  "visits",
  "visitChecks",
  "occurrences",
  "elevators",
  "opsTasks",
  "expenses",
  "expenseClasses",
  "suppliers",
  "accessLogs",
  "documents",
  "notifications",
  "halls",
  "reservations",
  "charges",
  "occupancies",
  "moveOuts",
  "audit",
] as const satisfies readonly Exclude<keyof DemoData, "settings">[];
export type CollectionName = (typeof COLLECTIONS)[number];

export function initialAll(): DemoData {
  const d = initialData();
  return { ...d, occupancies: createSeedOccupancies(d.residents), moveOuts: createSeedMoveOuts(d.residents) };
}

function addH(date: Date, hours: number) {
  return new Date(date.getTime() + hours * 3600 * 1000).toISOString();
}

function upsert<T extends { id: string }>(list: T[], item: T) {
  const exists = list.some((x) => x.id === item.id);
  return exists ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];
}

type Ctx = { session: () => Session | null; seed?: string; counter: number };
let defaultSession: () => Session | null = () => null;
let ctx: Ctx | null = null;

/** Fornecedor de sessão por omissão (cliente: sessão autenticada no browser). */
export function setDefaultSessionProvider(fn: () => Session | null) {
  defaultSession = fn;
}

/**
 * Executa `fn` (síncrona) com a sessão e uma semente de identificadores. A mesma semente produz os
 * mesmos identificadores no cliente (execução optimista) e no servidor (execução autoritativa).
 */
export function runWithContext<T>(c: { session?: Session | null; seed?: string }, fn: () => T): T {
  const prev = ctx;
  const sess = c.session === undefined ? undefined : c.session;
  ctx = { session: sess === undefined ? () => defaultSession() : () => sess, seed: c.seed, counter: 0 };
  try {
    return fn();
  } finally {
    ctx = prev;
  }
}

function session() {
  return ctx ? ctx.session() : defaultSession();
}

/** Identificador: determinístico quando existe semente (cliente e servidor coincidem). */
function nid(prefix: string) {
  if (ctx?.seed) {
    ctx.counter += 1;
    return `${prefix}_${ctx.seed}${ctx.counter.toString(36)}`;
  }
  return uid(prefix);
}

/** Verificação de permissão ao nível da operação (não apenas da interface). */
function assertCan(permission: Permission) {
  if (!can(session()?.role, permission)) throw new PermissionError(permission);
}

function audit(action: string, entity: string, entityId: string, details?: string): AuditEntry {
  const sess = session();
  return { id: nid("aud"), at: new Date().toISOString(), by: sess?.name ?? "Sistema", role: sess?.role ?? "administrador", action, entity, entityId, details };
}

function notif(title: string, body: string, roles: AppNotification["roles"], href?: string, residentId?: string): AppNotification {
  return { id: nid("ntf"), title, body, at: new Date().toISOString(), read: false, roles, href, ...(residentId ? { residentId } : {}) };
}

let receiptSeq = 0;
function receiptNumber(prefix = "REC") {
  const year = currentYear();
  if (ctx?.seed) {
    ctx.counter += 1;
    return `${prefix}-${year}-${ctx.seed.slice(0, 6).toUpperCase()}${ctx.counter}`;
  }
  receiptSeq += 1;
  return `${prefix}-${year}-${String(Date.now()).slice(-5)}${receiptSeq}`;
}

/** Estado de uma quota não paga em função da data limite. */
export function unpaidStatus(q: Pick<Quota, "dueDate">): Quota["status"] {
  return q.dueDate < todayISO() ? "em_atraso" : "pendente";
}

/** Presença actual de um convidado, calculada a partir do histórico de confirmações. */
export function guestPresence(checks: VisitCheck[], visitId: string, guestId: string): GuestPresence {
  const last = checks.filter((c) => c.visitId === visitId && c.guestId === guestId).sort((a, b) => a.at.localeCompare(b.at)).at(-1);
  return !last ? "aguardando" : last.type === "entrada" ? "no_interior" : "saiu";
}


export type DomainSet = (p: Partial<DemoData> | ((s: DemoData) => Partial<DemoData>)) => void;
export type DomainGet = () => DemoData;

/** Cria as acções sobre um estado (store zustand no cliente ou estado carregado da base de dados no servidor). */
export function createActions(set: DomainSet, get: DomainGet): DemoActions {
  const self: DemoActions = {

      saveBlock: (input) => {
        assertCan("blocks.manage");
        const code = (input.code ?? "").trim().toUpperCase();
        if (!BLOCK_CODE_RE.test(code)) throw new Error("Código do bloco inválido: use 1 a 4 letras ou algarismos (ex.: 01, 11, A).");
        set((s) => {
          const cur = s.blocks.find((b) => b.id === input.id);
          const clash = s.blocks.find((b) => b.code.toUpperCase() === code && b.id !== input.id);
          if (clash) throw new Error(`Já existe um bloco com o código ${clash.code}.`);
          if (cur && cur.code !== code && s.apartments.some((a) => a.block === cur.code)) throw new Error(`O código do bloco ${cur.code} não pode ser alterado: tem fracções associadas.`);
          const block: Block = {
            id: cur?.id ?? blockId(code),
            code,
            name: input.name?.trim().slice(0, 120) || undefined,
            description: input.description?.trim().slice(0, 2000) || undefined,
            active: input.active !== false,
          };
          const what = !cur ? "Bloco registado" : cur.active && !block.active ? "Bloco desactivado" : !cur.active && block.active ? "Bloco reactivado" : "Bloco editado";
          return { blocks: upsert(s.blocks, block), audit: [audit(what, "block", block.id, `Bloco ${code}${block.name ? ` · ${block.name}` : ""}`), ...s.audit] };
        });
      },
      deleteBlock: (id) => {
        assertCan("blocks.manage");
        set((s) => {
          const b = s.blocks.find((x) => x.id === id);
          if (!b) throw new Error("Bloco inexistente.");
          const n = s.apartments.filter((a) => a.block === b.code).length;
          if (n) throw new Error(`O bloco ${b.code} tem ${n} fracção(ões) associada(s): só pode ser desactivado (o histórico é preservado).`);
          return { blocks: s.blocks.filter((x) => x.id !== id), audit: [audit("Bloco eliminado", "block", id, `Bloco ${b.code}`), ...s.audit] };
        });
      },

      saveApartment: (input) => {
        assertCan("apartments.manage");
        const role = session()?.role;
        set((s) => {
          const block = (input.block ?? "").trim().toUpperCase();
          const number = (input.number ?? "").trim().toUpperCase();
          if (!number || !/^[0-9A-Z-]{1,8}$/.test(number)) throw new Error("Número da fracção inválido (1 a 8 letras ou algarismos).");
          const cur = s.apartments.find((a) => a.id === input.id);
          const blk = s.blocks.find((b) => b.code === block);
          if (!blk) throw new Error(`O bloco ${block || "indicado"} não está registado. Registe-o primeiro em Blocos.`);
          if ((!cur || cur.block !== block) && !blk.active) throw new Error(`O bloco ${block} está desactivado: não aceita novas fracções.`);
          const clash = s.apartments.find((a) => a.block === block && a.number === number && a.id !== input.id);
          if (clash) throw new Error(`Já existe a fracção Bloco ${block} · N.º ${number}.`);
          if (cur && (cur.block !== block || cur.number !== number)) {
            const links = apartmentLinks(s, cur.id);
            if (links.total) throw new Error(`A fracção ${cur.block}-${cur.number} tem histórico associado (${linksSummary(links)}): o bloco e o número não podem ser alterados. Desactive-a e registe uma nova fracção.`);
          }
          // o vínculo morador ↔ fracção dá acesso aos dados da fracção: só os perfis operacionais o alteram
          if (!can(role, "residents.manage") && (input.residentId || undefined) !== (cur?.residentId || undefined)) {
            throw new Error("A associação de moradores à fracção é feita em Pedidos de acesso ou em Moradores, pelos perfis autorizados.");
          }
          if (cur?.active && input.active === false && cur.residentId) {
            const r = s.residents.find((x) => x.id === cur.residentId);
            if (r && r.status === "activo") throw new Error(`A fracção tem um morador activo (${r.name}). Encerre primeiro a ocupação antes de a desactivar.`);
          }
          const apt: Apartment = { ...input, id: cur?.id ?? aptId(block, number), block, number };
          // mantém a relação morador ↔ apartamento coerente
          const residents = s.residents.map((r) =>
            r.id === apt.residentId ? { ...r, apartmentId: apt.id } : r.apartmentId === apt.id && r.id !== apt.residentId ? { ...r, apartmentId: undefined } : r,
          );
          const what = !cur ? "Fracção registada" : cur.active && !apt.active ? "Fracção desactivada" : !cur.active && apt.active ? "Fracção reactivada" : "Fracção editada";
          return { apartments: upsert(s.apartments, apt), residents, audit: [audit(what, "apartment", apt.id, `Bloco ${apt.block} · ${apt.number}`), ...s.audit] };
        });
      },
      deleteApartment: (id) => {
        assertCan("apartments.manage");
        const st = get();
        const a = st.apartments.find((x) => x.id === id);
        if (!a) throw new Error("Fracção inexistente.");
        const links = apartmentLinks(st, id);
        if (links.total) throw new Error(`A fracção ${a.block}-${a.number} tem registos associados (${linksSummary(links)}): só pode ser desactivada, para preservar o histórico.`);
        set((s) => ({
          apartments: s.apartments.filter((a) => a.id !== id),
          residents: s.residents.map((r) => (r.apartmentId === id ? { ...r, apartmentId: undefined } : r)),
        }));
      },

      saveResident: (res) => {
        // o morador pode actualizar os seus próprios dados de contacto
        const sess = session();
        const own = sess?.role === "morador" && sess.residentId === res.id;
        if (own) {
          // o próprio morador só actualiza contactos: nunca o vínculo à fracção nem o estado
          const cur = get().residents.find((r) => r.id === res.id);
          if (!cur || (cur.apartmentId || undefined) !== (res.apartmentId || undefined) || cur.status !== res.status || cur.type !== res.type) {
            throw new Error("Operação não autorizada: a fracção e o estado do morador são geridos pela Administração.");
          }
        } else if (!can(sess?.role, "residents.manage")) {
          // correcção cadastral (Administrador de Configuração): nunca muda o vínculo de um morador existente
          assertCan("residents.cadastre");
          const cur = get().residents.find((r) => r.id === res.id);
          if (cur && (cur.apartmentId || undefined) !== (res.apartmentId || undefined)) {
            throw new Error("A fracção de um morador já registado só pode ser alterada pelos perfis autorizados (Moradores / Pedidos de acesso).");
          }
          if (!cur && res.apartmentId && get().apartments.find((a) => a.id === res.apartmentId)?.residentId) {
            throw new Error("A fracção já tem um morador associado.");
          }
        }
        set((s) => {
          const apartments = s.apartments.map((a) => {
            if (a.id === res.apartmentId) return { ...a, residentId: res.id, status: "ocupado" as const };
            if (a.residentId === res.id && a.id !== res.apartmentId) return { ...a, residentId: undefined };
            return a;
          });
          return { residents: upsert(s.residents, res), apartments };
        });
      },
      deleteResident: (id) => {
        assertCan("residents.manage");
        set((s) => ({
          residents: s.residents.filter((r) => r.id !== id),
          apartments: s.apartments.map((a) => (a.residentId === id ? { ...a, residentId: undefined } : a)),
        }));
      },

      updateSettings: (patch) => {
        // valores da reserva: Administração · quotas: Administração / Gestor Financeiro
        if ("reservationFee" in patch || "reservationHoldHours" in patch) assertCan("halls.manage");
        if ("quotaByTypology" in patch || "dueDay" in patch || "allowPartial" in patch) assertCan("quotas.manage");
        set((s) => ({ settings: { ...s.settings, ...patch }, audit: [audit("Configuração actualizada", "settings", "settings", JSON.stringify(patch)), ...s.audit] }));
      },

      emitQuotas: (period) => {
        assertCan("quotas.manage");
        const s = get();
        const { year, quarter } = parseQuarter(period);
        const existing = new Set(s.quotas.filter((q) => q.period === period).map((q) => q.apartmentId));
        const dueDate = quotaDueDate(period, s.settings.dueDay);
        // uma quota por fracção e por trimestre (sem cobrança duplicada); valor pela tipologia da fracção
        const created: Quota[] = s.apartments
          .filter((a) => a.active && !existing.has(a.id))
          .map((a) => ({
            id: `quo_${a.id}_${period}`,
            apartmentId: a.id,
            period,
            year,
            quarter,
            description: quotaDescription(period),
            amount: s.settings.quotaByTypology[a.typology],
            typology: a.typology,
            paidAmount: 0,
            dueDate,
            status: unpaidStatus({ dueDate }),
          }));
        set({ quotas: [...s.quotas, ...created], audit: [audit("Quotas emitidas", "quota", period, `${created.length} quotas`), ...s.audit] });
        return created.length;
      },

      submitPayment: (input) => {
        assertCan("payments.submit");
        const sess = session()!;
        const s = get();
        const resident = s.residents.find((r) => r.id === sess.residentId);
        const quota = s.quotas.find((q) => q.id === input.quotaId);
        if (!quota || quota.apartmentId !== resident?.apartmentId) throw new PermissionError("payments.submit");
        if (quota.status === "pago") throw new Error("Esta quota já se encontra paga.");
        if (s.payments.some((p) => p.quotaId === quota.id && p.status === "em_analise")) throw new Error("Já existe um comprovativo em validação para esta quota.");
        const remaining = quota.amount - quota.paidAmount;
        if (input.amount <= 0 || input.amount > remaining) throw new Error(`Valor inválido. Montante em dívida: ${remaining.toLocaleString("pt-AO")} Kz.`);
        if (input.amount < remaining && !s.settings.allowPartial) throw new Error("Os pagamentos parciais não estão autorizados.");
        // fracção e morador vêm da quota e da sessão (nunca dos dados enviados pelo cliente)
        const payment: Payment = { ...input, apartmentId: quota.apartmentId, residentId: resident!.id, id: nid("pay"), status: "em_analise", submittedAt: new Date().toISOString() };
        const apt = s.apartments.find((a) => a.id === quota.apartmentId);
        set({
          payments: [payment, ...s.payments],
          quotas: s.quotas.map((q) => (q.id === input.quotaId ? { ...q, status: "em_analise", paymentId: payment.id } : q)),
          notifications: [
            notif(
              "Comprovativo para validação",
              `${sess.name} · Bloco ${apt?.block} · ${apt?.number} (${apt?.typology}) · ${quota.description} · ${input.amount.toLocaleString("pt-AO")} Kz${input.reference ? ` · ${input.reference}` : ""}`,
              ["gestor", "financeiro"],
              "/painel/pagamentos",
            ),
            ...s.notifications,
          ],
          audit: [audit("Comprovativo submetido", "payment", payment.id, `${quota.description} · ${input.amount} Kz`), ...s.audit],
        });
        return payment;
      },

      reviewPayment: (paymentId, decision, opts = {}) => {
        assertCan("payments.review");
        const sess = session()!;
        const s = get();
        const payment = s.payments.find((p) => p.id === paymentId);
        if (!payment) throw new Error("Pagamento inexistente.");
        // uma única decisão final por comprovativo — impede aprovações duplicadas ou contraditórias
        if (payment.status !== "em_analise")
          throw new Error(`Este comprovativo já foi ${payment.status === "aprovado" ? "aprovado" : "rejeitado"} por ${payment.reviewedBy ?? "outro responsável"}${payment.reviewedAt ? ` em ${new Date(payment.reviewedAt).toLocaleString("pt-PT")}` : ""}.`);
        if (decision === "rejeitado" && !opts.note?.trim()) throw new Error("Indique a justificação da rejeição.");
        const quota = s.quotas.find((q) => q.id === payment.quotaId)!;
        const validated = decision === "aprovado" ? (opts.validatedAmount ?? payment.amount) : undefined;
        if (validated !== undefined) {
          if (validated <= 0 || validated > quota.amount - quota.paidAmount) throw new Error("Valor validado inválido.");
          if (validated < quota.amount - quota.paidAmount && !s.settings.allowPartial) throw new Error("Os pagamentos parciais não estão autorizados.");
        }
        const now = new Date().toISOString();
        const updated: Payment = {
          ...payment,
          status: decision,
          reviewedBy: sess.name,
          reviewedByRole: sess.role,
          reviewedAt: now,
          note: opts.note?.trim() || undefined,
          validatedAmount: validated,
          receiptNumber: decision === "aprovado" ? receiptNumber() : undefined,
        };
        const payments = s.payments.map((p) => (p.id === paymentId ? updated : p));
        const recomputed = quotaStatusFrom(quota, payments.filter((p) => p.quotaId === quota.id));
        set({
          payments,
          quotas: s.quotas.map((q) => (q.id === quota.id ? { ...q, ...recomputed } : q)),
          notifications: [
            notif(
              decision === "aprovado" ? (recomputed.status === "parcial" ? "Pagamento parcialmente validado" : "Pagamento aprovado") : "Comprovativo rejeitado",
              `${quota.description} — ${decision === "aprovado" ? `${validated!.toLocaleString("pt-AO")} Kz validados por ${sess.name}.` : opts.note}`,
              ["morador"],
              "/painel/minhas-quotas",
              payment.residentId,
            ),
            notif(`Comprovativo ${decision === "aprovado" ? "aprovado" : "rejeitado"} por ${sess.name}`, quota.description, ["gestor", "financeiro"].filter((r) => r !== sess.role) as AppNotification["roles"], "/painel/pagamentos"),
            ...s.notifications,
          ],
          audit: [audit(decision === "aprovado" ? "Pagamento aprovado" : "Pagamento rejeitado", "payment", paymentId, `${validated ?? 0} Kz · comprovativo ${payment.proof?.name ?? "—"}${opts.note ? ` · ${opts.note}` : ""}`), ...s.audit],
        });
      },

      registerPayment: (input) => {
        assertCan("payments.register");
        const sess = session()!;
        const s = get();
        // reenvio do mesmo formulário (duplo clique, ligação lenta) → recusado, sem novo pagamento
        if (input.clientKey && s.payments.some((p) => p.clientKey === input.clientKey)) throw new Error("Este pagamento já foi registado (pedido repetido).");
        const quota = s.quotas.find((q) => q.id === input.quotaId);
        if (!quota) throw new Error("Seleccione a fracção e a quota.");
        if (input.apartmentId && quota.apartmentId !== input.apartmentId) throw new Error("A quota seleccionada não pertence à fracção indicada. Actualize a página e seleccione de novo.");
        if (!s.apartments.some((a) => a.id === quota.apartmentId)) throw new Error("Fracção inexistente.");
        if (s.payments.some((p) => p.quotaId === quota.id && p.status === "em_analise")) throw new Error("Existe um comprovativo em validação para esta quota — decida-o primeiro.");
        const remaining = Math.round((quota.amount - quota.paidAmount) * 100) / 100;
        if (remaining <= 0) throw new Error("Esta quota já se encontra paga.");
        if (!(input.amount > 0) || input.amount > remaining) throw new Error(`Valor inválido. Montante em dívida nesta quota: ${remaining.toLocaleString("pt-AO")} Kz.`);
        if (input.amount < remaining && !s.settings.allowPartial) throw new Error("Os pagamentos parciais não estão autorizados.");
        if (!input.paidAt || input.paidAt.slice(0, 10) > todayISO()) throw new Error("Indique uma data de pagamento válida (não futura).");
        const approve = input.validate !== false && can(sess.role, "payments.review");
        const now = new Date().toISOString();
        const apt = s.apartments.find((a) => a.id === quota.apartmentId);
        const payment: Payment = {
          id: nid("pay"),
          quotaId: quota.id,
          apartmentId: quota.apartmentId,
          residentId: apt?.residentId,
          amount: input.amount,
          method: input.method,
          reference: (input.reference ?? "").trim(),
          paidAt: `${input.paidAt.slice(0, 10)}T12:00:00`,
          submittedAt: now,
          proof: input.proof,
          status: approve ? "aprovado" : "em_analise",
          ...(approve ? { reviewedBy: sess.name, reviewedByRole: sess.role, reviewedAt: now, validatedAmount: input.amount, receiptNumber: receiptNumber() } : {}),
          registeredBy: sess.name,
          submittedBy: sess.name,
          channel: "presencial",
          clientKey: input.clientKey,
          note: input.note?.trim() || undefined,
        };
        const payments = [payment, ...s.payments];
        const recomputed = quotaStatusFrom(quota, payments.filter((p) => p.quotaId === quota.id));
        set({
          payments,
          quotas: s.quotas.map((q) => (q.id === quota.id ? { ...q, ...recomputed, paymentId: payment.id } : q)),
          notifications: approve
            ? [notif("Pagamento registado pela gestão", `${quota.description} — ${input.amount.toLocaleString("pt-AO")} Kz · recibo ${payment.receiptNumber}`, ["morador"], "/painel/minhas-quotas", payment.residentId), ...s.notifications]
            : [notif("Pagamento presencial para validação", `${apt ? `Bloco ${apt.block} · ${apt.number}` : ""} · ${quota.description} · ${input.amount.toLocaleString("pt-AO")} Kz${input.proof ? "" : " · sem comprovativo"}`, ["gestor", "financeiro"], "/painel/pagamentos"), ...s.notifications],
          audit: [audit(approve ? "Pagamento presencial registado e validado" : "Pagamento presencial registado (em validação)", "payment", payment.id, `${quota.description} · ${input.amount} Kz · ${input.method}${input.proof ? ` · comprovativo ${input.proof.name}` : " · sem comprovativo"}`), ...s.audit],
        });
        return payment;
      },

      addExpense: (e) => {
        assertCan("expenses.record");
        const sess = session()!;
        if (!e.description?.trim() || !(e.amount > 0)) throw new Error("Indique a descrição e o valor da despesa.");
        if (!e.date && !e.paymentDate && !e.invoiceDate) throw new Error("Indique a data da despesa.");
        const s = get();
        const money = normalizeExpenseMoney(e);
        const supplier = normalizeSupplier(e, s.suppliers);
        const cls = classify(e, s.expenseClasses, e.category);
        if (supplier.invoiceRef && (supplier.supplierId || supplier.nif) && s.expenses.some((x) => x.status !== "anulada" && x.invoiceRef === supplier.invoiceRef && ((supplier.supplierId && x.supplierId === supplier.supplierId) || (supplier.nif && x.nif === supplier.nif))))
          throw new Error(`Já existe uma despesa com a factura ${supplier.invoiceRef} deste fornecedor.`);
        const status = e.status ?? "pendente";
        if (!["pendente", "aprovada", "paga"].includes(status)) throw new Error("Estado inicial inválido.");
        if (status === "aprovada") assertCan("expenses.manage");
        if (status === "paga" && !e.paymentDate) throw new Error("Indique a data do pagamento.");
        if (e.paymentDate && e.paymentDate > todayISO()) throw new Error("A data do pagamento não pode ser futura.");
        const date = e.paymentDate ?? e.invoiceDate ?? e.date;
        const competence = e.competence ?? date.slice(0, 7);
        if (!COMPETENCE_RE.test(competence)) throw new Error("Competência inválida (AAAA-MM).");
        const now = new Date().toISOString();
        const { payrollSheetId: _ignored, payments: _p, paidAmount: _pa, ...rest } = e;
        void _ignored;
        void _p;
        void _pa;
        const paidNow = status === "paga" ? money.netAmount : 0;
        const exp: Expense = {
          ...rest,
          ...supplier,
          ...cls,
          ...money,
          id: nid("exp"),
          date,
          competence,
          period: quarterOf(`${competence}-15`),
          status,
          paidAmount: paidNow,
          payments: status === "paga" ? [{ id: nid("xpp"), date: e.paymentDate!, amount: paidNow, by: sess.name, at: now }] : undefined,
          createdBy: sess.name,
          history: [
            ...(e.history ?? []),
            { at: now, by: sess.name, text: e.source ? `Importada de ${e.source.file} (linha ${e.source.row}).` : `Despesa registada${status === "paga" ? ` como paga em ${e.paymentDate}` : ""} (competência ${competence}).` },
            ...(money.netAmount !== netOf(money.amount, money.vat, money.withholding) ? [{ at: now, by: sess.name, text: `Líquido apurado pela administração (${money.netAmount}) difere do cálculo valor + IVA − retenção em ${subKz(money.netAmount, netOf(money.amount, money.vat, money.withholding))} Kz.` }] : []),
          ],
        };
        set((st) => ({ expenses: [exp, ...st.expenses], audit: [audit("Despesa registada", "expense", exp.id, `${exp.category} · ${exp.amount} Kz${exp.invoiceRef ? ` · ${exp.invoiceRef}` : ""} · competência ${competence}`), ...st.audit] }));
        return exp;
      },
      updateExpense: (id, patch, note) => {
        assertCan("expenses.record");
        const sess = session()!;
        const s = get();
        const cur = s.expenses.find((x) => x.id === id);
        if (!cur) throw new Error("Despesa inexistente.");
        if (cur.status === "anulada") throw new Error("Despesa anulada — não pode ser alterada.");
        // o vínculo à folha salarial é gerido pela Gestão de Pessoal; o estado, pelas acções próprias
        const { payrollSheetId: _ps, status: st, ...clean } = patch as Partial<Expense>;
        void _ps;
        if (st !== undefined && st !== cur.status) throw new Error("O estado da despesa muda apenas por aprovação, pagamento ou anulação.");
        if (clean.competence !== undefined && !COMPETENCE_RE.test(clean.competence)) throw new Error("Competência inválida (AAAA-MM).");
        const merged: Expense = { ...cur, ...clean };
        const money = normalizeExpenseMoney({ ...merged, netAmount: clean.netAmount ?? (clean.amount !== undefined || clean.vat !== undefined || clean.withholding !== undefined ? undefined : cur.netAmount) });
        const supplier = "supplierKind" in clean || "supplierId" in clean || "supplierName" in clean || "nif" in clean ? normalizeSupplier(merged, s.suppliers) : {};
        const cls = "familyId" in clean || "subfamilyId" in clean ? classify(merged, s.expenseClasses, cur.category) : {};
        const next: Expense = { ...merged, ...supplier, ...cls, ...money, id };
        next.period = next.competence ? quarterOf(`${next.competence}-15`) : quarterOf(next.date);
        const changed = Object.keys(clean).filter((k) => JSON.stringify((cur as unknown as Record<string, unknown>)[k]) !== JSON.stringify((next as unknown as Record<string, unknown>)[k]));
        next.history = [...(cur.history ?? []), { at: new Date().toISOString(), by: sess.name, text: `Corrigida: ${changed.join(", ") || "sem alterações"}${note ? ` — ${note}` : ""}` }];
        set({ expenses: s.expenses.map((x) => (x.id === id ? next : x)), audit: [audit("Despesa corrigida", "expense", id, changed.map((k) => `${k}: ${JSON.stringify((cur as unknown as Record<string, unknown>)[k])} → ${JSON.stringify((next as unknown as Record<string, unknown>)[k])}`).join("; ").slice(0, 900)), ...s.audit] });
      },
      confirmExpenseCompetence: (ids, competence) => {
        assertCan("expenses.record");
        if (!COMPETENCE_RE.test(competence)) throw new Error("Competência inválida (AAAA-MM).");
        const sess = session()!;
        const s = get();
        const now = new Date().toISOString();
        const target = new Set(ids);
        let n = 0;
        const expenses = s.expenses.map((x) => {
          if (!target.has(x.id) || x.competence || x.status === "anulada") return x;
          n++;
          return { ...x, competence, period: quarterOf(`${competence}-15`), history: [...(x.history ?? []), { at: now, by: sess.name, text: `Competência confirmada: ${competence}.` }] };
        });
        if (!n) throw new Error("Nenhum lançamento com competência por rever.");
        set({ expenses, audit: [audit("Competência de despesas confirmada", "expense", ids.slice(0, 3).join(","), `${n} lançamento(s) → ${competence}`), ...s.audit] });
        return n;
      },
      saveExpenseClass: (c) => {
        assertCan("expenses.classes");
        const sess = session()!;
        const s = get();
        const name = c.name?.trim();
        if (!name) throw new Error("Indique o nome.");
        const existing = c.id ? s.expenseClasses.find((x) => x.id === c.id) : undefined;
        if (c.id && !existing) throw new Error("Família inexistente.");
        const parentId = existing ? existing.parentId : c.parentId || undefined;
        if (parentId) {
          const parent = s.expenseClasses.find((x) => x.id === parentId);
          if (!parent || parent.parentId) throw new Error("A subfamília tem de pertencer a uma família.");
        }
        const norm = (v: string) => v.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().trim();
        if (s.expenseClasses.some((x) => x.id !== existing?.id && (x.parentId ?? "") === (parentId ?? "") && norm(x.name) === norm(name))) throw new Error(`Já existe "${name}" ${parentId ? "nesta família" : "na lista de famílias"}.`);
        const legacy = parentId ? undefined : (c.legacyCategory ?? existing?.legacyCategory ?? "Administração");
        if (legacy && !LEGACY_CATEGORIES.includes(legacy)) throw new Error("Categoria de indicadores inválida.");
        const siblings = s.expenseClasses.filter((x) => (x.parentId ?? "") === (parentId ?? ""));
        const next: ExpenseClass = {
          id: existing?.id ?? nid("xc"),
          name,
          parentId,
          legacyCategory: legacy,
          position: c.position ?? existing?.position ?? Math.max(0, ...siblings.map((x) => x.position)) + 1,
          active: existing?.active ?? true,
          createdAt: existing?.createdAt ?? new Date().toISOString(),
          createdBy: existing?.createdBy ?? sess.name,
        };
        set({ expenseClasses: upsert(s.expenseClasses, next), audit: [audit(existing ? "Família de despesa alterada" : parentId ? "Subfamília de despesa criada" : "Família de despesa criada", "expense_class", next.id, name), ...s.audit] });
        return next;
      },
      setExpenseClassActive: (id, active) => {
        assertCan("expenses.classes");
        const s = get();
        const cur = s.expenseClasses.find((x) => x.id === id);
        if (!cur) throw new Error("Família inexistente.");
        set({ expenseClasses: s.expenseClasses.map((x) => (x.id === id ? { ...x, active } : x)), audit: [audit(active ? "Família de despesa reactivada" : "Família de despesa desactivada", "expense_class", id, cur.name), ...s.audit] });
      },
      approveExpense: (id) => {
        assertCan("expenses.manage");
        const sess = session()!;
        const s = get();
        const cur = s.expenses.find((x) => x.id === id);
        if (!cur || cur.status !== "pendente") throw new Error("Só é possível aprovar despesas pendentes.");
        set({
          expenses: s.expenses.map((x) => (x.id === id ? { ...x, status: "aprovada", history: [...(x.history ?? []), { at: new Date().toISOString(), by: sess.name, text: "Despesa aprovada." }] } : x)),
          audit: [audit("Despesa aprovada", "expense", id), ...s.audit],
        });
      },
      payExpense: (id, p) => {
        assertCan("expenses.manage");
        const sess = session()!;
        const s = get();
        const cur = s.expenses.find((x) => x.id === id);
        if (!cur) throw new Error("Despesa inexistente.");
        if (cur.status === "anulada" || cur.status === "paga" || !cur.status) throw new Error("Esta despesa não está por pagar.");
        const due = subKz(cur.netAmount ?? cur.amount, cur.paidAmount ?? 0);
        if (!(p.amount > 0) || !isKz(p.amount) || subKz(p.amount, due) > 0) throw new Error(`Valor inválido. Em falta: ${due.toLocaleString("pt-AO")} Kz.`);
        const now = new Date().toISOString();
        const paidAmount = roundKz(subKz(cur.paidAmount ?? 0, -p.amount));
        const status = subKz(cur.netAmount ?? cur.amount, paidAmount) <= 0 ? "paga" : "parcialmente_paga";
        set({
          expenses: s.expenses.map((x) =>
            x.id === id
              ? {
                  ...x,
                  paidAmount,
                  status,
                  paymentDate: p.date,
                  payments: [...(x.payments ?? []), { id: nid("xpp"), date: p.date, amount: p.amount, method: p.method, reference: p.reference, by: sess.name, at: now }],
                  history: [...(x.history ?? []), { at: now, by: sess.name, text: `Pagamento de ${p.amount.toLocaleString("pt-AO")} Kz (${status === "paga" ? "liquidada" : "parcial"}).` }],
                }
              : x,
          ),
          audit: [audit("Pagamento de despesa", "expense", id, `${p.amount} Kz · ${p.date}`), ...s.audit],
        });
      },
      voidExpense: (id, reason) => {
        assertCan("expenses.manage");
        if (!reason?.trim()) throw new Error("Indique o motivo da anulação.");
        const sess = session()!;
        const s = get();
        const cur = s.expenses.find((x) => x.id === id);
        if (!cur || cur.status === "anulada") throw new Error("Despesa inexistente ou já anulada.");
        set({
          expenses: s.expenses.map((x) => (x.id === id ? { ...x, status: "anulada", voidReason: reason.trim(), history: [...(x.history ?? []), { at: new Date().toISOString(), by: sess.name, text: `Anulada: ${reason.trim()}` }] } : x)),
          audit: [audit("Despesa anulada", "expense", id, reason.trim()), ...s.audit],
        });
      },
      deleteExpense: (id) => {
        assertCan("expenses.manage");
        const cur = get().expenses.find((x) => x.id === id);
        // registos financeiros com pagamentos ou já pagos são anulados, nunca apagados
        if (!cur) throw new Error("Despesa inexistente.");
        if (!cur.status || cur.status === "paga" || cur.status === "parcialmente_paga" || (cur.payments ?? []).length) throw new Error("Despesas pagas não podem ser eliminadas — utilize Anular.");
        set((s) => ({ expenses: s.expenses.filter((e) => e.id !== id), audit: [audit("Despesa eliminada", "expense", id, `${cur.description} · ${cur.amount} Kz`), ...s.audit] }));
      },

      saveSupplier: (sup) => {
        assertCan("suppliers.manage");
        const sess = session()!;
        if (!sup.name?.trim()) throw new Error("Indique o nome do fornecedor.");
        const s = get();
        const nif = sup.nif?.trim() || undefined;
        if (nif && s.suppliers.some((x) => x.id !== sup.id && x.nif === nif)) throw new Error(`Já existe um fornecedor com o NIF ${nif}.`);
        const existing = s.suppliers.find((x) => x.id === sup.id);
        const now = new Date().toISOString();
        const next: Supplier = { ...sup, id: sup.id || nid("sup"), name: sup.name.trim(), nif, createdAt: existing?.createdAt ?? now, history: [...(existing?.history ?? []), { at: now, by: sess.name, text: existing ? "Fornecedor actualizado." : "Fornecedor registado." }] };
        set({ suppliers: upsert(s.suppliers, next), audit: [audit(existing ? "Fornecedor actualizado" : "Fornecedor registado", "supplier", next.id, next.name), ...s.audit] });
        return next;
      },
      archiveSupplier: (id, archived) => {
        assertCan("suppliers.manage");
        const sess = session()!;
        set((s) => ({
          suppliers: s.suppliers.map((x) => (x.id === id ? { ...x, active: !archived, history: [...(x.history ?? []), { at: new Date().toISOString(), by: sess.name, text: archived ? "Arquivado." : "Reactivado." }] } : x)),
          audit: [audit(archived ? "Fornecedor arquivado" : "Fornecedor reactivado", "supplier", id), ...s.audit],
        }));
      },

      saveHall: (h) => {
        assertCan("halls.manage");
        set((s) => ({ halls: upsert(s.halls, h) }));
      },

      requestReservation: (input, opts = {}) => {
        assertCan("reservations.request");
        self.expireReservations();
        const sess = session()!;
        const s = get();
        const resident = s.residents.find((r) => r.id === sess.residentId);
        if (!resident?.apartmentId) throw new PermissionError("reservations.request");
        const hall = s.halls.find((h) => h.id === input.hallId && h.active);
        if (!hall) throw new Error("Salão indisponível.");
        if (input.date <= todayISO()) throw new Error("Escolha uma data futura.");
        const holder = s.reservations.find((r) => r.hallId === input.hallId && r.date === input.date && BLOCKING_RESERVATION.includes(r.status));
        if (holder && !opts.waitlist) throw new Error(RESERVATION_CONFLICT_MSG);
        if (holder?.status === "confirmada") throw new Error(RESERVATION_CONFLICT_MSG);
        if (s.reservations.some((r) => r.residentId === resident.id && r.hallId === input.hallId && r.date === input.date && (BLOCKING_RESERVATION.includes(r.status) || r.status === "em_espera")))
          throw new Error("Já tem um pedido para este salão nesta data.");
        const now = new Date();
        const status: ReservationStatus = holder ? "em_espera" : "pendente_pagamento";
        const res: Reservation = {
          ...input,
          id: nid("rsv"),
          residentId: resident.id,
          apartmentId: resident.apartmentId,
          fee: s.settings.reservationFee,
          status,
          createdAt: now.toISOString(),
          expiresAt: status === "pendente_pagamento" ? addH(now, s.settings.reservationHoldHours) : undefined,
          history: [{ id: nid("rh"), at: now.toISOString(), by: sess.name, text: status === "em_espera" ? "Pedido em lista de espera." : "Pedido de reserva — data bloqueada provisoriamente até ao pagamento.", status }],
        };
        set({
          reservations: [res, ...s.reservations],
          notifications: [notif("Novo pedido de reserva", `${hall.name} · ${input.date} · ${input.eventName}`, ["financeiro"], "/painel/reservas"), ...s.notifications],
          audit: [audit("Reserva solicitada", "reservation", res.id, `${hall.name} · ${input.date} · ${status}`), ...s.audit],
        });
        return res;
      },

      submitReservationPayment: (id, input) => {
        assertCan("reservations.request");
        const sess = session()!;
        const s = get();
        const r = s.reservations.find((x) => x.id === id);
        if (!r || r.residentId !== sess.residentId) throw new PermissionError("reservations.request");
        if (r.status !== "pendente_pagamento") throw new Error("Esta reserva não está a aguardar pagamento.");
        const now = new Date().toISOString();
        set({
          reservations: s.reservations.map((x) =>
            x.id === id ? { ...x, status: "em_validacao", payment: { reference: input.reference, proof: input.proof, submittedAt: now }, history: [...x.history, { id: nid("rh"), at: now, by: sess.name, text: "Comprovativo de pagamento enviado.", status: "em_validacao" }] } : x,
          ),
          notifications: [notif("Pagamento de reserva para validação", `${r.eventName} · ${r.date} · ${r.fee.toLocaleString("pt-AO")} Kz`, ["financeiro"], "/painel/reservas"), ...s.notifications],
          audit: [audit("Pagamento de reserva submetido", "reservation", id), ...s.audit],
        });
      },

      reviewReservationPayment: (id, decision, note) => {
        assertCan("reservations.validate");
        const sess = session()!;
        const s = get();
        const r = s.reservations.find((x) => x.id === id);
        if (!r) throw new Error("Reserva inexistente.");
        if (r.status !== "em_validacao") throw new Error("Este pagamento já foi decidido.");
        if (decision === "rejeitado" && !note?.trim()) throw new Error("Indique a justificação da rejeição.");
        const now = new Date();
        const status: ReservationStatus = decision === "aprovado" ? "confirmada" : "pendente_pagamento";
        set({
          reservations: s.reservations.map((x) =>
            x.id === id
              ? {
                  ...x,
                  status,
                  expiresAt: status === "pendente_pagamento" ? addH(now, s.settings.reservationHoldHours) : undefined,
                  payment: { ...x.payment!, reviewedBy: sess.name, reviewedAt: now.toISOString(), note, receiptNumber: decision === "aprovado" ? receiptNumber("REC-RES") : undefined },
                  history: [...x.history, { id: nid("rh"), at: now.toISOString(), by: sess.name, text: decision === "aprovado" ? "Pagamento validado — reserva confirmada." : `Comprovativo rejeitado: ${note}`, status }],
                }
              : x,
          ),
          notifications: [notif(decision === "aprovado" ? "Reserva confirmada" : "Pagamento da reserva rejeitado", `${r.eventName} · ${r.date}${note ? ` — ${note}` : ""}`, ["morador"], "/painel/reservas", r.residentId), ...s.notifications],
          audit: [audit(decision === "aprovado" ? "Reserva confirmada" : "Pagamento de reserva rejeitado", "reservation", id, note), ...s.audit],
        });
      },

      cancelReservation: (id, reason) => {
        const sess = session()!;
        const s = get();
        const r = s.reservations.find((x) => x.id === id);
        if (!r) throw new Error("Reserva inexistente.");
        const own = sess.role === "morador" && r.residentId === sess.residentId;
        if (!own && !can(sess.role, "reservations.validate") && sess.role !== "administrador") throw new PermissionError("reservations.validate");
        if (r.status === "cancelada" || r.status === "expirada") return;
        const now = new Date();
        let reservations = s.reservations.map((x) => (x.id === id ? { ...x, status: "cancelada" as const, history: [...x.history, { id: nid("rh"), at: now.toISOString(), by: sess.name, text: `Reserva cancelada${reason ? `: ${reason}` : ""}.`, status: "cancelada" as const }] } : x));
        reservations = promoteWaitlist(reservations, r.hallId, r.date, s.settings.reservationHoldHours);
        set({ reservations, audit: [audit("Reserva cancelada", "reservation", id, reason), ...s.audit] });
      },

      updateReservationGuests: (id, guests) => {
        const sess = session()!;
        const r = get().reservations.find((x) => x.id === id);
        if (!r || sess.role !== "morador" || r.residentId !== sess.residentId) throw new PermissionError("reservations.request");
        set((s) => ({ reservations: s.reservations.map((x) => (x.id === id ? { ...x, guests } : x)) }));
      },

      expireReservations: () => {
        const s = get();
        const now = new Date();
        const expired = s.reservations.filter((r) => r.status === "pendente_pagamento" && r.expiresAt && new Date(r.expiresAt) < now);
        if (!expired.length) return 0;
        let reservations = s.reservations.map((r) =>
          expired.some((e) => e.id === r.id) ? { ...r, status: "expirada" as const, history: [...r.history, { id: nid("rh"), at: now.toISOString(), by: "Sistema", text: "Reserva provisória expirada por falta de pagamento.", status: "expirada" as const }] } : r,
        );
        expired.forEach((e) => (reservations = promoteWaitlist(reservations, e.hallId, e.date, s.settings.reservationHoldHours)));
        set({ reservations, audit: [...expired.map((e) => ({ ...audit("Reserva expirada", "reservation", e.id), by: "Sistema" })), ...s.audit] });
        return expired.length;
      },

      proposeCharge: (c) => {
        assertCan("charges.propose");
        if (!c.justification.trim() || c.amount <= 0) throw new Error("O encargo exige fundamentação e valor.");
        const sess = session()!;
        const charge: Charge = { ...c, id: nid("chg"), date: todayISO(), status: "proposto", proposedBy: sess.name };
        set((s) => ({
          charges: [charge, ...s.charges],
          notifications: [notif("Encargo proposto para validação", `${c.description} · ${c.amount.toLocaleString("pt-AO")} Kz`, ["administrador"], "/painel/desocupacao"), ...s.notifications],
          audit: [audit("Encargo proposto", "charge", charge.id, `${c.amount} Kz · ${c.justification}`), ...s.audit],
        }));
      },

      decideCharge: (id, decision) => {
        // confirmar/anular: validação administrativa · liquidar (registo de pagamento): Administração e Gestor
        assertCan(decision === "pago" ? "payments.register" : "charges.confirm");
        const sess = session()!;
        set((s) => ({
          charges: s.charges.map((c) => (c.id === id ? { ...c, status: decision, confirmedBy: decision === "confirmado" ? sess.name : c.confirmedBy } : c)),
          audit: [audit(`Encargo ${decision}`, "charge", id), ...s.audit],
        }));
      },

      requestMoveOut: (input) => {
        assertCan("moveout.request");
        const sess = session()!;
        const s = get();
        const resident = s.residents.find((r) => r.id === sess.residentId);
        const apt = s.apartments.find((a) => a.id === resident?.apartmentId);
        if (!resident || !apt) throw new PermissionError("moveout.request");
        if (s.moveOuts.some((m) => m.residentId === resident.id && !["concluida", "cancelada"].includes(m.status))) throw new Error("Já existe um processo de desocupação em curso.");
        if (!input.plannedDate || input.plannedDate < todayISO()) throw new Error("Indique uma data prevista de saída válida.");
        const year = todayISO().slice(0, 4);
        const seq = s.moveOuts.filter((m) => m.reference.includes(`-${year}-`)).length + 1;
        const now = new Date().toISOString();
        const mo: MoveOut = {
          id: nid("mov"),
          reference: `DES-${year}-${String(seq).padStart(3, "0")}`,
          residentId: resident.id,
          residentName: resident.name,
          apartmentId: apt.id,
          block: apt.block,
          number: apt.number,
          typology: apt.typology,
          plannedDate: input.plannedDate,
          reason: input.reason,
          contact: input.contact,
          notes: input.notes,
          status: "solicitacao_recebida",
          createdAt: now,
          financial: { status: "pendente" },
          operational: { status: "pendente", checklist: newChecklist() },
          history: [{ id: nid("mh"), at: now, by: resident.name, text: "Solicitação de desocupação submetida.", status: "solicitacao_recebida" }],
        };
        set({
          moveOuts: [mo, ...s.moveOuts],
          notifications: [notif(`Solicitação de desocupação ${mo.reference}`, `${resident.name} · Bloco ${apt.block} · ${apt.number} · saída prevista ${input.plannedDate}`, ["gestor", "financeiro", "administrador"], "/painel/desocupacao"), ...s.notifications],
          audit: [audit("Desocupação solicitada", "moveout", mo.id, mo.reference), ...s.audit],
        });
        return mo;
      },

      runFinancialCheck: (id, notes) => {
        assertCan("moveout.financial");
        const sess = session()!;
        const s = get();
        const m = s.moveOuts.find((x) => x.id === id);
        if (!m || ["concluida", "cancelada", "autorizada"].includes(m.status)) throw new Error("Processo não disponível para verificação.");
        const acc = accountFor(s, m);
        const ok = acc.canIssueClearance;
        const now = new Date().toISOString();
        const financial: MoveOut["financial"] = { status: ok ? "regularizada" : "regularizacao_pendente", by: sess.name, at: now, notes, debtAtCheck: acc.confirmedDebt + acc.inValidation };
        const status = nextMoveOutStatus({ ...m, financial });
        set({
          moveOuts: s.moveOuts.map((x) =>
            x.id === id
              ? { ...x, financial, status, history: [...x.history, { id: nid("mh"), at: now, by: sess.name, text: ok ? "Verificação financeira: situação regularizada." : `Verificação financeira: Regularização Financeira Pendente (${(acc.confirmedDebt + acc.inValidation).toLocaleString("pt-AO")} Kz).`, status }] }
              : x,
          ),
          notifications: ok ? s.notifications : [notif("Regularização Financeira Pendente", `Processo ${m.reference}: existem valores em aberto. Consulte a conta corrente.`, ["morador"], "/painel/desocupacao", m.residentId), ...s.notifications],
          audit: [audit("Verificação financeira", "moveout", id, ok ? "regularizada" : `pendente ${acc.confirmedDebt}`), ...s.audit],
        });
      },

      saveOperationalCheck: (id, input) => {
        assertCan("moveout.operational");
        const sess = session()!;
        const s = get();
        const m = s.moveOuts.find((x) => x.id === id);
        if (!m || ["concluida", "cancelada", "autorizada"].includes(m.status)) throw new Error("Processo não disponível para verificação.");
        const items = Object.values(input.checklist);
        if (input.conclude && items.some((i) => i.state === "pendente" || i.state === "com_pendencias")) throw new Error("Existem itens pendentes ou com pendências — resolva-os antes de concluir a verificação operacional.");
        const now = new Date().toISOString();
        const operational: MoveOut["operational"] = { ...m.operational, checklist: input.checklist, notes: input.notes, report: input.report ?? m.operational.report, status: input.conclude ? "concluida" : "pendente", by: sess.name, at: now };
        const status = nextMoveOutStatus({ ...m, operational });
        set({
          moveOuts: s.moveOuts.map((x) => (x.id === id ? { ...x, operational, status, history: [...x.history, { id: nid("mh"), at: now, by: sess.name, text: input.conclude ? "Verificação operacional concluída." : "Verificação operacional actualizada.", status }] } : x)),
          audit: [audit(input.conclude ? "Verificação operacional concluída" : "Vistoria actualizada", "moveout", id), ...s.audit],
        });
      },

      authorizeMoveOut: (id, notes) => {
        assertCan("moveout.authorize");
        const sess = session()!;
        const s = get();
        const m = s.moveOuts.find((x) => x.id === id);
        if (!m) throw new Error("Processo inexistente.");
        if (m.authorization) throw new Error(`Este processo já foi autorizado por ${m.authorization.by}.`);
        const acc = accountFor(s, m);
        // a declaração de quitação NÃO pode ser emitida com dívidas confirmadas ou pagamentos por validar
        if (!acc.canIssueClearance) throw new Error(`Regularização Financeira Pendente: ${(acc.confirmedDebt + acc.inValidation).toLocaleString("pt-AO")} Kz em aberto ou por validar.`);
        if (m.financial.status !== "regularizada") throw new Error("A verificação financeira ainda não foi concluída.");
        if (m.operational.status !== "concluida") throw new Error("A verificação operacional ainda não foi concluída.");
        const now = new Date().toISOString();
        set({
          moveOuts: s.moveOuts.map((x) =>
            x.id === id ? { ...x, status: "autorizada", authorization: { by: sess.name, role: sess.role, at: now, notes }, history: [...x.history, { id: nid("mh"), at: now, by: sess.name, text: "Autorização administrativa de saída emitida.", status: "autorizada" }] } : x,
          ),
          notifications: [notif("Saída autorizada", `Processo ${m.reference} — Bloco ${m.block} · ${m.number}`, ["morador", "porteiro", "administrador"], "/painel/desocupacao", m.residentId), ...s.notifications],
          audit: [audit("Saída autorizada", "moveout", id, notes), ...s.audit],
        });
      },

      completeMoveOut: (id) => {
        assertCan("moveout.complete");
        const sess = session()!;
        const s = get();
        const m = s.moveOuts.find((x) => x.id === id);
        if (!m || m.status !== "autorizada") throw new Error("Só é possível concluir processos autorizados.");
        const now = new Date().toISOString();
        const today = todayISO();
        // desocupação efectiva: liberta a fracção e preserva o histórico do antigo morador
        set({
          moveOuts: s.moveOuts.map((x) => (x.id === id ? { ...x, status: "concluida", completedAt: now, history: [...x.history, { id: nid("mh"), at: now, by: sess.name, text: "Desocupação concluída — fracção disponível.", status: "concluida" }] } : x)),
          apartments: s.apartments.map((a) => (a.id === m.apartmentId ? { ...a, status: "disponivel", residentId: undefined } : a)),
          residents: s.residents.map((r) => (r.id === m.residentId ? { ...r, status: "inactivo", apartmentId: undefined, notes: `Antigo morador de Bloco ${m.block} · ${m.number} — saída em ${today} (processo ${m.reference}).` } : r)),
          occupancies: s.occupancies.map((o) => (o.residentId === m.residentId && o.apartmentId === m.apartmentId && !o.to ? { ...o, to: today } : o)),
          audit: [audit("Desocupação concluída", "moveout", id, m.reference), ...s.audit],
        });
      },

      cancelMoveOut: (id, reason) => {
        const sess = session()!;
        const s = get();
        const m = s.moveOuts.find((x) => x.id === id);
        if (!m) throw new Error("Processo inexistente.");
        const own = sess.role === "morador" && m.residentId === sess.residentId;
        if (!own && !can(sess.role, "moveout.complete")) throw new PermissionError("moveout.complete");
        if (["concluida", "cancelada"].includes(m.status)) return;
        const now = new Date().toISOString();
        set({
          moveOuts: s.moveOuts.map((x) => (x.id === id ? { ...x, status: "cancelada", history: [...x.history, { id: nid("mh"), at: now, by: sess.name, text: `Processo cancelado${reason ? `: ${reason}` : ""}.`, status: "cancelada" }] } : x)),
          audit: [audit("Desocupação cancelada", "moveout", id, reason), ...s.audit],
        });
      },

      saveCircular: (c) => {
        assertCan("circulars.issue");
        const dup = get().circulars.some((x) => x.id !== c.id && x.year === c.year && x.sequence === c.sequence);
        if (dup) throw new Error(`Já existe a circular ${c.number}.`);
        // notificação aos moradores destinatários quando a circular fica publicada (deduplicada por circular + morador)
        set((s) => ({ circulars: upsert(s.circulars, c), notifications: [...publicationNotifications(s, { kind: "circular", item: c }), ...s.notifications] }));
      },
      deleteCircular: (id) => {
        assertCan("circulars.issue");
        set((s) => ({ circulars: s.circulars.filter((c) => c.id !== id) }));
      },

      saveNotice: (n) => {
        assertCan("notices.publish");
        // notificação aos moradores quando o comunicado fica publicado (deduplicada por comunicado + morador)
        set((s) => ({ notices: upsert(s.notices, n), notifications: [...publicationNotifications(s, { kind: "notice", item: n }), ...s.notifications] }));
      },
      deleteNotice: (id) => {
        assertCan("notices.publish");
        set((s) => ({ notices: s.notices.filter((n) => n.id !== id) }));
      },

      saveVisit: (v) => {
        assertCan("visits.create");
        const sess = session();
        // o morador só gere autorizações da sua própria fracção
        const existing = get().visits.find((x) => x.id === v.id);
        if (v.residentId !== sess?.residentId || (existing && existing.residentId !== sess?.residentId)) throw new PermissionError("visits.create");
        const isNew = !existing;
        set((s) => ({
          visits: upsert(s.visits, v),
          notifications: isNew
            ? [
                {
                  id: nid("ntf"),
                  title: v.kind === "grupo" ? "Nova visita de grupo autorizada" : "Nova visita autorizada",
                  body: v.kind === "grupo" ? `${v.eventName} — ${v.guests.length} convidados` : v.guests[0]?.name ?? "",
                  at: new Date().toISOString(),
                  read: false,
                  roles: ["porteiro"],
                  href: "/painel/portaria",
                },
                ...s.notifications,
              ]
            : s.notifications,
        }));
      },
      cancelVisit: (id) => {
        assertCan("visits.create");
        const v = get().visits.find((x) => x.id === id);
        if (!v || v.residentId !== session()?.residentId) throw new PermissionError("visits.create");
        set((s) => ({ visits: s.visits.map((x) => (x.id === id ? { ...x, status: "cancelada", updatedAt: new Date().toISOString() } : x)) }));
      },

      checkGuest: (visitId, guestId, type) => {
        // a Portaria confirma entrada/saída SEM alterar a autorização original
        assertCan("visits.check");
        const s = get();
        const visit = s.visits.find((v) => v.id === visitId);
        const guest = visit?.guests.find((g) => g.id === guestId);
        if (!visit || !guest || visit.status !== "autorizada") throw new Error("Autorização inexistente ou cancelada.");
        const presence = guestPresence(s.visitChecks, visitId, guestId);
        if (type === "entrada" && presence === "no_interior") throw new Error("A entrada já foi confirmada.");
        if (type === "saida" && presence !== "no_interior") throw new Error("Só é possível registar a saída após a entrada.");
        const now = new Date().toISOString();
        const by = session()?.name ?? "Portaria";
        set({
          visitChecks: [...s.visitChecks, { id: nid("chk"), visitId, guestId, type, at: now, by }],
          accessLogs: [{ id: nid("acc"), at: now, type, person: guest.name, category: "visitante", apartmentId: visit.apartmentId, gate: "Entrada principal" }, ...s.accessLogs],
        });
      },

      saveOccurrence: (o) => {
        assertCan("occurrences.manage");
        set((s) => ({ occurrences: upsert(s.occurrences, o) }));
      },

      reportOccurrence: (input) => {
        assertCan("occurrences.report");
        const sess = session()!;
        const s = get();
        const resident = s.residents.find((r) => r.id === sess.residentId);
        const apt = s.apartments.find((a) => a.id === resident?.apartmentId);
        const now = new Date().toISOString();
        const occ: Occurrence = {
          ...input,
          id: nid("oc"),
          priority: "media",
          status: "aberta",
          block: apt?.block,
          apartmentId: apt?.id,
          residentId: resident?.id,
          createdAt: now,
          reportedBy: sess.name,
          history: [{ id: nid("oh"), at: now, by: sess.name, role: sess.role, text: sess.role === "morador" ? "Ocorrência submetida pelo morador." : "Ocorrência registada.", status: "aberta" }],
        };
        set({
          occurrences: [occ, ...s.occurrences],
          notifications: [
            { id: nid("ntf"), title: "Nova ocorrência", body: `${occ.category} — ${occ.title}${apt ? ` (Bloco ${apt.block} · ${apt.number})` : ""}`, at: now, read: false, roles: ["gestor"], href: "/painel/ocorrencias" },
            ...s.notifications,
          ],
        });
        return occ;
      },

      updateOccurrence: (id, patch, note) => {
        assertCan("occurrences.manage");
        const sess = session()!;
        const now = new Date().toISOString();
        set((s) => ({
          occurrences: s.occurrences.map((o) => {
            if (o.id !== id) return o;
            const changes: string[] = [];
            if (patch.status && patch.status !== o.status) changes.push(`Estado: ${patch.status.replace("_", " ")}`);
            if (patch.assignee !== undefined && patch.assignee !== o.assignee) changes.push(`Responsável: ${patch.assignee || "—"}`);
            if (patch.priority && patch.priority !== o.priority) changes.push(`Prioridade: ${patch.priority}`);
            const ev: OccurrenceEvent = { id: nid("oh"), at: now, by: sess.name, role: sess.role, text: [changes.join(" · "), note].filter(Boolean).join(" — ") || "Actualização.", status: patch.status };
            const resolved = patch.status === "resolvida" && o.status !== "resolvida";
            return { ...o, ...patch, resolvedAt: resolved ? now : patch.status && patch.status !== "resolvida" ? undefined : o.resolvedAt, history: [...o.history, ev] };
          }),
        }));
      },

      addOccurrenceNote: (id, text) => {
        assertCan("occurrences.supervise");
        const sess = session()!;
        set((s) => ({
          occurrences: s.occurrences.map((o) =>
            o.id === id ? { ...o, history: [...o.history, { id: nid("oh"), at: new Date().toISOString(), by: sess.name, role: sess.role, text: sess.role === "administrador" ? `Supervisão: ${text}` : text }] } : o,
          ),
        }));
      },

      saveElevator: (e) => {
        assertCan("elevators.manage");
        set((s) => ({ elevators: upsert(s.elevators, e) }));
      },
      deleteElevator: (id) => {
        assertCan("elevators.manage");
        set((s) => ({ elevators: s.elevators.filter((e) => e.id !== id) }));
      },

      setElevatorStatus: (id, status, input) => {
        assertCan("elevators.manage");
        const sess = session()!;
        const s = get();
        const elv = s.elevators.find((e) => e.id === id);
        if (!elv) throw new Error("Elevador inexistente.");
        const now = new Date().toISOString();
        const today = todayISO();
        let occurrences = s.occurrences;
        let notifications = s.notifications;
        // avaria → cria ocorrência ligada (mesma fonte de dados para os dois dashboards)
        if (status === "avariado" && input.createOccurrence) {
          const occ: Occurrence = {
            id: nid("oc"),
            title: `Elevador ${elv.code} avariado`,
            description: input.description,
            category: "Elevadores",
            priority: "urgente",
            status: "aberta",
            block: elv.block,
            location: `Bloco ${elv.block} — elevador`,
            elevatorId: elv.id,
            assignee: elv.provider,
            createdAt: now,
            reportedBy: sess.name,
            history: [{ id: nid("oh"), at: now, by: sess.name, role: sess.role, text: "Avaria registada no módulo Elevadores.", status: "aberta" }],
          };
          occurrences = [occ, ...occurrences];
          notifications = [
            { id: nid("ntf"), title: `Elevador avariado — Bloco ${elv.block}`, body: input.description, at: now, read: false, roles: ["administrador", "gestor"], href: "/painel/elevadores" },
            ...notifications,
          ];
        }
        // reposição em funcionamento → resolve ocorrências de elevador em aberto
        if (status === "operacional") {
          occurrences = occurrences.map((o) =>
            o.elevatorId === id && o.status !== "resolvida"
              ? { ...o, status: "resolvida", resolvedAt: now, resolution: input.description, history: [...o.history, { id: nid("oh"), at: now, by: sess.name, role: sess.role, text: `Resolvida no módulo Elevadores: ${input.description}`, status: "resolvida" }] }
              : o,
          );
        }
        set({
          occurrences,
          notifications,
          elevators: s.elevators.map((e) =>
            e.id === id
              ? {
                  ...e,
                  status,
                  lastMaintenance: input.type === "manutencao" || input.type === "intervencao" ? today : e.lastMaintenance,
                  history: [...e.history, { id: nid("elh"), at: now, by: sess.name, type: input.type, description: input.description, status }],
                }
              : e,
          ),
        });
      },

      saveOpsTask: (t) => {
        assertCan("operations.manage");
        set((s) => ({ opsTasks: upsert(s.opsTasks, t) }));
      },
      deleteOpsTask: (id) => {
        assertCan("operations.manage");
        set((s) => ({ opsTasks: s.opsTasks.filter((t) => t.id !== id) }));
      },

      addDocument: (d) => {
        assertCan("documents.manage");
        set((s) => ({ documents: [d, ...s.documents] }));
      },
      deleteDocument: (id) => {
        assertCan("documents.manage");
        set((s) => ({ documents: s.documents.filter((d) => d.id !== id) }));
      },

      markNotificationsRead: (ids) => {
        const userId = session()?.userId;
        set((s) => ({
          notifications: s.notifications.map((n) => (ids.includes(n.id) ? { ...n, read: true, readBy: userId && !(n.readBy ?? []).includes(userId) ? [...(n.readBy ?? []), userId] : n.readBy } : n)),
        }));
      },

      resetDemo: () => set(initialAll()),
  };
  return self;
}

/** Etiqueta legível de uma fracção: "Bloco 06 · 201". */
export function formatApt(a: Pick<Apartment, "block" | "number">) {
  return `Bloco ${a.block} · ${a.number}`;
}

/** Lookup rápido de apartamento → etiqueta legível. */
/** Código de bloco: 1 a 4 letras ou algarismos (conserva zeros à esquerda, ex.: "01"). */
export const BLOCK_CODE_RE = /^[0-9A-Z]{1,4}$/;

export interface ApartmentLinks {
  residents: number;
  occupancies: number;
  quotas: number;
  payments: number;
  receipts: number;
  charges: number;
  reservations: number;
  moveOuts: number;
  visits: number;
  total: number;
}

/** Registos que dependem de uma fracção (impedem a eliminação e a alteração de bloco/número). */
export function apartmentLinks(s: Pick<DemoData, "residents" | "occupancies" | "quotas" | "payments" | "charges" | "reservations" | "moveOuts" | "visits">, id: string): ApartmentLinks {
  const l = {
    residents: s.residents.filter((r) => r.apartmentId === id).length,
    occupancies: s.occupancies.filter((o) => o.apartmentId === id).length,
    quotas: s.quotas.filter((q) => q.apartmentId === id).length,
    payments: s.payments.filter((p) => p.apartmentId === id).length,
    receipts: s.payments.filter((p) => p.apartmentId === id && p.receiptNumber).length,
    charges: s.charges.filter((c) => c.apartmentId === id).length,
    reservations: s.reservations.filter((r) => r.apartmentId === id).length,
    moveOuts: s.moveOuts.filter((m) => m.apartmentId === id).length,
    visits: s.visits.filter((v) => v.apartmentId === id).length,
  };
  return { ...l, total: l.residents + l.occupancies + l.quotas + l.payments + l.charges + l.reservations + l.moveOuts + l.visits };
}

const LINK_LABELS: [keyof Omit<ApartmentLinks, "total">, string][] = [
  ["residents", "morador(es)"],
  ["occupancies", "ocupação(ões)"],
  ["quotas", "quota(s)"],
  ["payments", "pagamento(s)"],
  ["receipts", "recibo(s)"],
  ["charges", "encargo(s)"],
  ["reservations", "reserva(s)"],
  ["moveOuts", "desocupação(ões)"],
  ["visits", "visita(s)"],
];

export function linksSummary(l: Partial<Omit<ApartmentLinks, "total">>) {
  return LINK_LABELS.filter(([k]) => (l[k] ?? 0) > 0).map(([k, label]) => `${l[k]} ${label}`).join(", ");
}

export function aptLabel(apartments: Apartment[], id?: string) {
  if (!id) return "—";
  const a = apartments.find((x) => x.id === id);
  if (a) return formatApt(a);
  const [, block, number] = id.split("_");
  return block && number ? `Bloco ${block} · ${number}` : id;
}

/** Promove o primeiro pedido em espera quando uma data volta a ficar livre. */
function promoteWaitlist(reservations: Reservation[], hallId: string, date: string, holdHours: number): Reservation[] {
  if (reservations.some((r) => r.hallId === hallId && r.date === date && BLOCKING_RESERVATION.includes(r.status))) return reservations;
  const next = reservations.filter((r) => r.hallId === hallId && r.date === date && r.status === "em_espera").sort((a, b) => a.createdAt.localeCompare(b.createdAt))[0];
  if (!next) return reservations;
  const now = new Date();
  return reservations.map((r) =>
    r.id === next.id ? { ...r, status: "pendente_pagamento", expiresAt: addH(now, holdHours), history: [...r.history, { id: nid("rh"), at: now.toISOString(), by: "Sistema", text: "Data libertada — pedido promovido da lista de espera.", status: "pendente_pagamento" }] } : r,
  );
}

/** Conta corrente da fracção no período de ocupação do morador do processo. */
export function accountFor(s: Pick<DemoData, "quotas" | "payments" | "charges" | "reservations" | "occupancies">, m: Pick<MoveOut, "apartmentId" | "residentId">) {
  const occupancy = s.occupancies.find((o) => o.apartmentId === m.apartmentId && o.residentId === m.residentId);
  return computeAccount({ apartmentId: m.apartmentId, quotas: s.quotas, payments: s.payments, charges: s.charges, reservations: s.reservations, occupancy });
}

/** Estado do processo de desocupação a partir das verificações. */
function nextMoveOutStatus(m: Pick<MoveOut, "financial" | "operational" | "status">): MoveOutStatus {
  if (m.status === "autorizada" || m.status === "concluida" || m.status === "cancelada") return m.status;
  if (m.financial.status === "regularizacao_pendente") return "regularizacao_pendente";
  if (m.financial.status === "regularizada" && m.operational.status === "concluida") return "aguardando_aprovacao";
  if (m.financial.status === "regularizada") return "em_verificacao_operacional";
  if (m.operational.status === "concluida") return "em_verificacao_financeira";
  return m.financial.status === "pendente" && m.status === "solicitacao_recebida" && !m.operational.at ? "solicitacao_recebida" : "em_verificacao_financeira";
}

const LEGACY_CATEGORIES: Expense["category"][] = ["Limpeza", "Jardinagem", "Manutenção", "Elevadores", "Segurança e portaria", "Energia e água", "Administração"];

/** Valores monetários exactos (duas casas). O líquido registado pode diferir do cálculo (arredondamento do mapa). */
function normalizeExpenseMoney(e: Pick<Expense, "amount" | "vat" | "withholding" | "netAmount">) {
  for (const [k, v] of [["valor", e.amount], ["IVA", e.vat ?? 0], ["retenção", e.withholding ?? 0], ["líquido", e.netAmount ?? 0]] as const) {
    if (!Number.isFinite(v) || v < 0) throw new Error(`Valor inválido (${k}).`);
    if (!isKz(v)) throw new Error(`O ${k} deve ter no máximo duas casas decimais.`);
  }
  if (!(e.amount > 0)) throw new Error("O valor da despesa deve ser positivo.");
  const amount = roundKz(e.amount);
  const vat = roundKz(e.vat ?? 0);
  const withholding = roundKz(e.withholding ?? 0);
  const calc = netOf(amount, vat, withholding);
  const netAmount = e.netAmount === undefined || e.netAmount === null ? calc : roundKz(e.netAmount);
  if (netAmount <= 0) throw new Error("O líquido pago deve ser positivo.");
  // diferenças acima de 1 Kz não são arredondamentos: exigem correcção dos valores
  if (Math.abs(subKz(netAmount, calc)) > 1) throw new Error(`O líquido (${netAmount}) difere do cálculo valor + IVA − retenção (${calc}) em mais de 1 Kz. Verifique os valores.`);
  return { amount, vat, withholding, netAmount };
}

/** Fornecedor habitual (cadastro) ou ocasional ("Outros fornecedores"). */
function normalizeSupplier(e: Partial<Expense>, suppliers: Supplier[]): Pick<Expense, "supplierKind" | "supplierId" | "supplierName" | "nif" | "invoiceRef"> {
  const kind = e.supplierKind ?? (e.supplierId ? "habitual" : e.supplierName ? "ocasional" : undefined);
  const nif = e.nif?.trim() || undefined;
  const invoiceRef = e.invoiceRef?.trim() || undefined;
  if (kind === "habitual") {
    const sup = suppliers.find((x) => x.id === e.supplierId);
    if (!sup) throw new Error("Seleccione um fornecedor habitual do cadastro.");
    return { supplierKind: "habitual", supplierId: sup.id, supplierName: sup.name, nif: nif ?? sup.nif, invoiceRef };
  }
  if (kind === "ocasional") {
    const name = e.supplierName?.trim();
    if (!name) throw new Error("Identifique o prestador ocasional (nome).");
    return { supplierKind: "ocasional", supplierId: undefined, supplierName: name, nif, invoiceRef };
  }
  return { supplierKind: undefined, supplierId: undefined, supplierName: undefined, nif, invoiceRef };
}

/** Família/subfamília (a categoria antiga dos indicadores segue a família). */
function classify(e: Pick<Expense, "familyId" | "subfamilyId">, classes: ExpenseClass[], fallback: Expense["category"]): Pick<Expense, "familyId" | "subfamilyId" | "category"> {
  if (!e.familyId) {
    if (e.subfamilyId) throw new Error("Seleccione a família da subfamília.");
    return { familyId: undefined, subfamilyId: undefined, category: LEGACY_CATEGORIES.includes(fallback) ? fallback : "Administração" };
  }
  const fam = classes.find((c) => c.id === e.familyId && !c.parentId);
  if (!fam) throw new Error("Família de despesa inexistente.");
  let subfamilyId: string | undefined;
  if (e.subfamilyId) {
    const sub = classes.find((c) => c.id === e.subfamilyId);
    if (!sub || sub.parentId !== fam.id) throw new Error("A subfamília não pertence à família seleccionada.");
    subfamilyId = sub.id;
  } else if (classes.some((c) => c.parentId === fam.id && c.active)) throw new Error(`Seleccione a subfamília de ${fam.name}.`);
  return { familyId: fam.id, subfamilyId, category: fam.legacyCategory ?? (LEGACY_CATEGORIES.includes(fallback) ? fallback : "Administração") };
}

/** Identificador curto e estável (FNV-1a) para chaves de deduplicação longas. */
function shortHash(text: string) {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h.toString(36);
}

/**
 * Notificações de publicação (circulares e comunicados) para os moradores do público-alvo.
 * - só quando o conteúdo está efectivamente disponível (circular "publicada", comunicado "publicado");
 *   rascunhos não notificam; ao publicar mais tarde, notificam nesse momento;
 * - destinatários: moradores activos com fracção; circulares respeitam a selecção por bloco/fracção;
 * - chave de deduplicação por publicação + destinatário = identificador da notificação (chave primária na
 *   base de dados): novas tentativas, edições e republicações não duplicam; ao alargar os destinatários de
 *   uma publicação já publicada, só os novos destinatários são notificados.
 */
export function publicationNotifications(
  s: Pick<DemoData, "residents" | "apartments" | "notifications">,
  p: { kind: "circular"; item: Circular } | { kind: "notice"; item: InternalNotice },
): AppNotification[] {
  const available = p.kind === "circular" ? p.item.status === "publicada" : p.item.status === "publicado";
  if (!available) return [];
  const existing = new Set(s.notifications.map((n) => n.id));
  const apts = new Map(s.apartments.map((a) => [a.id, a]));
  const at = new Date().toISOString();
  const out: AppNotification[] = [];
  for (const r of s.residents) {
    if (r.status !== "activo" || !r.apartmentId) continue;
    const apt = apts.get(r.apartmentId);
    if (!apt) continue;
    if (p.kind === "circular" && !circularTargets(p.item, apt)) continue;
    const raw = `ntf_pub_${p.kind === "circular" ? "c" : "n"}_${p.item.id}_${r.id}`;
    const id = raw.length <= 80 ? raw : `ntf_pub_${shortHash(raw)}_${r.id}`.slice(0, 80);
    if (existing.has(id)) continue;
    out.push(
      p.kind === "circular"
        ? { id, title: `Nova circular N.º ${p.item.number}`, body: `${p.item.subject} · ${formatLongDatePT(p.item.date)}`, at, read: false, roles: ["morador"], href: `/painel/circulares/ver?id=${p.item.id}`, residentId: r.id }
        : { id, title: `Novo comunicado: ${p.item.title}`.slice(0, 255), body: `${p.item.body.slice(0, 180)}${p.item.body.length > 180 ? "…" : ""} · ${formatLongDatePT(p.item.date)}`, at, read: false, roles: ["morador"], href: `/painel/comunicados?id=${p.item.id}`, residentId: r.id },
    );
  }
  return out;
}
