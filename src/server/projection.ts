/**
 * Projecção do estado por perfil: o servidor só envia a cada utilizador os dados que o perfil
 * pode consultar (matriz de permissões). Dados de outros moradores são omitidos ou anonimizados.
 */
import type { DemoData } from "@/domain/engine";
import { randomBytes } from "node:crypto";
import type { MoveOut, Payment, Quota, Reservation, Session } from "@/types";
import { can } from "@/config/permissions";

const none = <T,>(): T[] => [];

function notificationsFor(sess: Session, d: DemoData) {
  return d.notifications
    .filter((n) => n.roles.includes(sess.role) && (sess.role !== "morador" || !n.residentId || n.residentId === sess.residentId))
    .map(({ readBy, ...n }) => ({ ...n, read: readBy ? readBy.includes(sess.userId) : n.read }));
}

function anonymousReservation(r: Reservation): Reservation {
  return { ...r, residentId: "", apartmentId: "", eventName: "Reservado", eventType: "", guests: [], notes: undefined, payment: undefined, history: [], expectedGuests: 0 };
}

function publicMoveOut(m: MoveOut): MoveOut {
  return {
    ...m,
    reason: undefined,
    notes: undefined,
    contact: "",
    financial: { status: m.financial.status },
    operational: { status: m.operational.status, checklist: m.operational.checklist },
    history: [],
  };
}

/** Páginas dos módulos Quotas, Pagamentos, Pagamento presencial, Comprovativos e Conta corrente. */
const PAYMENT_MODULES = ["/painel/quotas", "/painel/pagamentos", "/painel/pagamento-presencial", "/painel/comprovativos", "/painel/conta-corrente"];

/**
 * Perfis com indicadores financeiros mas sem os módulos de quotas e pagamentos (Gestor Financeiro): recebem
 * apenas os valores necessários aos agregados do Dashboard, Receitas, Orçamento e Relatórios — sem fracção
 * (identificador aleatório por pedido), referência, comprovativo, morador, recibo, notas nem quem validou.
 */
function aggregateOnly(d: DemoData): Pick<DemoData, "quotas" | "payments"> {
  const tokens = new Map<string, string>();
  const tok = (prefix: string, id: string) => {
    const k = `${prefix}:${id}`;
    if (!tokens.has(k)) tokens.set(k, `${prefix}_${randomBytes(6).toString("hex")}`);
    return tokens.get(k)!;
  };
  const blockOf = new Map(d.apartments.map((a) => [a.id, a.block]));
  const quotas: Quota[] = d.quotas.map((q) => ({
    id: tok("q", q.id),
    apartmentId: tok("f", q.apartmentId),
    block: blockOf.get(q.apartmentId) ?? "",
    period: q.period,
    year: q.year,
    quarter: q.quarter,
    description: "",
    amount: q.amount,
    dueDate: q.dueDate,
    status: q.status,
    typology: q.typology,
    paidAmount: q.paidAmount,
  }));
  const payments: Payment[] = d.payments.map((p) => ({
    id: tok("p", p.id),
    quotaId: tok("q", p.quotaId),
    apartmentId: tok("f", p.apartmentId),
    amount: p.amount,
    validatedAmount: p.validatedAmount,
    method: p.method,
    reference: "",
    paidAt: p.paidAt,
    submittedAt: p.submittedAt,
    status: p.status,
  }));
  return { quotas, payments };
}

export function projectFor(sess: Session, d: DemoData): DemoData {
  const base: DemoData = { ...d, notifications: notificationsFor(sess, d), audit: sess.role === "administrador" ? d.audit : [] };

  if (sess.role === "administrador") return base;

  // colaboradora administrativa: despesas, fornecedores e classificação (sem moradores, quotas, pagamentos ou visitas)
  if (sess.role === "assistente") {
    return {
      ...base,
      apartments: none(),
      residents: none(),
      quotas: none(),
      payments: none(),
      charges: none(),
      occupancies: none(),
      expenses: can(sess.role, "expenses.view") ? d.expenses : none(),
      expenseClasses: can(sess.role, "expenses.view") ? d.expenseClasses : none(),
      suppliers: can(sess.role, "expenses.view") ? d.suppliers : none(),
      circulars: d.circulars.filter((c) => c.status === "publicada"),
      notices: d.notices.filter((n) => n.status === "publicado"),
      documents: d.documents.filter((x) => x.visibility !== "administracao"),
      visits: none(),
      visitChecks: none(),
      accessLogs: none(),
      occurrences: none(),
      elevators: none(),
      opsTasks: none(),
      halls: none(),
      reservations: none(),
      moveOuts: none(),
    };
  }

  // Administrador de Configuração: cadastro (blocos, fracções, moradores, ocupações) — nada financeiro, operacional ou de pessoal
  if (sess.role === "configurador") {
    return {
      ...base,
      quotas: none(),
      payments: none(),
      charges: none(),
      expenses: none(),
      expenseClasses: none(),
      suppliers: none(),
      circulars: none(),
      notices: none(),
      documents: none(),
      visits: none(),
      visitChecks: none(),
      accessLogs: none(),
      occurrences: none(),
      elevators: none(),
      opsTasks: none(),
      halls: none(),
      reservations: none(),
      moveOuts: none(),
    };
  }

  if (sess.role === "gestor" || sess.role === "financeiro") {
    // sem acesso aos módulos de quotas e pagamentos: só valores agregáveis e sem as notificações desses módulos
    const restricted = !can(sess.role, "payments.review") && !can(sess.role, "quotas.manage") && !can(sess.role, "accounts.view");
    return {
      ...base,
      ...(restricted ? { ...aggregateOnly(d), notifications: base.notifications.filter((n) => !PAYMENT_MODULES.some((m) => n.href === m || n.href?.startsWith(m + "?") || n.href?.startsWith(m + "/"))) } : {}),
      expenses: can(sess.role, "expenses.view") ? d.expenses : none(),
      expenseClasses: can(sess.role, "expenses.view") ? d.expenseClasses : none(),
      visits: can(sess.role, "visits.view_all") ? d.visits : none(),
      visitChecks: can(sess.role, "visits.view_all") ? d.visitChecks : none(),
      accessLogs: can(sess.role, "visits.view_all") ? d.accessLogs : none(),
    };
  }

  const minimalApartments = d.apartments.map((a) => ({ ...a, ownerName: "", notes: undefined, residentId: undefined }));

  if (sess.role === "porteiro") {
    return {
      ...base,
      apartments: minimalApartments,
      residents: d.residents.map((r) => ({ id: r.id, name: r.name, apartmentId: r.apartmentId, status: r.status, email: "", phone: "", documentId: "", type: r.type, since: r.since, dependents: [] })),
      quotas: none(),
      payments: none(),
      charges: none(),
      expenses: none(),
      expenseClasses: none(),
      suppliers: none(),
      occupancies: none(),
      circulars: none(),
      notices: none(),
      documents: none(),
      occurrences: none(),
      elevators: none(),
      opsTasks: none(),
      reservations: d.reservations.filter((r) => r.status === "confirmada"),
      moveOuts: d.moveOuts.filter((m) => m.status === "autorizada" || m.status === "concluida").map(publicMoveOut),
    };
  }

  // morador: apenas os seus dados
  const me = d.residents.find((r) => r.id === sess.residentId);
  const aptId = me?.apartmentId;
  const ownApt = (id?: string) => !!id && id === aptId;
  return {
    ...base,
    apartments: d.apartments.map((a) => (a.id === aptId ? a : { ...a, ownerName: "", notes: undefined, residentId: undefined })),
    residents: me ? [me] : [],
    quotas: d.quotas.filter((q) => ownApt(q.apartmentId)),
    payments: d.payments.filter((p) => ownApt(p.apartmentId) || p.residentId === sess.residentId),
    charges: d.charges.filter((c) => ownApt(c.apartmentId) && c.status !== "proposto"),
    occupancies: d.occupancies.filter((o) => o.residentId === sess.residentId),
    expenses: none(),
    expenseClasses: none(),
    suppliers: none(),
    circulars: d.circulars.filter((c) => c.status === "publicada"),
    notices: d.notices.filter((n) => n.status === "publicado"),
    documents: d.documents.filter((x) => x.visibility !== "administracao"),
    visits: d.visits.filter((v) => v.residentId === sess.residentId),
    visitChecks: d.visitChecks.filter((c) => d.visits.some((v) => v.id === c.visitId && v.residentId === sess.residentId)),
    accessLogs: none(),
    occurrences: d.occurrences.filter((o) => o.residentId === sess.residentId),
    opsTasks: none(),
    reservations: d.reservations.map((r) => (r.residentId === sess.residentId ? r : anonymousReservation(r))),
    moveOuts: d.moveOuts.filter((m) => m.residentId === sess.residentId),
  };
}
