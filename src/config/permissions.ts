import type { Role } from "@/types";

/**
 * Permissões por OPERAÇÃO (não apenas por menu).
 * São verificadas nas páginas, nas acções do motor de domínio (src/domain/engine.ts) e no servidor,
 * que executa todas as acções com a sessão autenticada (src/server/actions.ts).
 *
 *  - administrador → José Leiria (Administrador do Condomínio): gestão executiva e supervisão
 *  - gestor        → Nelson Rodrigues (Gestor Operacional): centro de gestão do condomínio — operações, cadastro,
 *                    finanças, despesas, orçamento, documentos, declarações e assinatura (excepto contas de
 *                    administração/Gestor Financeiro e eliminação de auditoria, que não existe para ninguém)
 *  - financeiro    → Saraiva (Gestor Financeiro): finanças, cobranças, despesas, reservas e verificação financeira
 *  - morador       → próprias quotas, comprovativos, visitas e ocorrências
 *  - porteiro      → controlo de entradas e saídas de visitantes
 *  - assistente    → colaboradora administrativa: lança despesas e trabalha em Gestão de Pessoal
 *                    (sem aprovar/pagar/anular despesas e sem acesso a quotas, moradores ou auditoria)
 *  - configurador  → Administrador de Configuração: configuração inicial e manutenção dos cadastros do condomínio
 *                    (blocos, fracções, proprietários, inquilinos, moradores) e conteúdo do site público.
 *                    SEM cobranças, pagamentos, quotas, recibos, despesas, folhas salariais, assinaturas,
 *                    decisões sobre pedidos de acesso, nem gestão de utilizadores/permissões.
 */
export type Permission =
  | "executive.view"
  | "finance.view"
  | "finance.limited"
  | "reports.executive"
  | "reports.financial"
  | "reports.financial_limited"
  | "reports.operational"
  | "blocks.manage"
  | "cadastre.view"
  | "residents.cadastre"
  | "site.content.edit"
  | "site.content.publish"
  | "apartments.manage"
  | "residents.manage"
  | "residents.view"
  | "access.requests"
  | "quotas.manage"
  | "payments.review"
  | "payments.register"
  | "payments.submit"
  | "receipts.issue"
  | "accounts.view"
  | "expenses.manage"
  | "expenses.view"
  | "expenses.record"
  | "expenses.classes"
  | "staff.view"
  | "staff.manage"
  | "payroll.view"
  | "payroll.manage"
  | "payroll.validate"
  | "notices.publish"
  | "notices.view"
  | "circulars.issue"
  | "circulars.view_all"
  | "visits.create"
  | "visits.view_all"
  | "visits.check"
  | "occurrences.manage"
  | "occurrences.supervise"
  | "occurrences.view"
  | "occurrences.report"
  | "elevators.manage"
  | "elevators.view"
  | "operations.manage"
  | "operations.view"
  | "halls.manage"
  | "reservations.request"
  | "reservations.validate"
  | "reservations.view_all"
  | "reservations.events"
  | "moveout.request"
  | "moveout.view_all"
  | "moveout.financial"
  | "moveout.operational"
  | "moveout.authorize"
  | "moveout.complete"
  | "moveout.authorized_view"
  | "charges.propose"
  | "charges.confirm"
  | "documents.manage"
  | "settings.manage"
  | "users.manage"
  | "users.manage_privileged"
  | "data.import"
  | "holders.manage"
  | "suppliers.manage"
  | "budget.view"
  | "budget.manage"
  | "revenues.manage"
  | "declarations.request"
  | "declarations.manage"
  | "declarations.sign"
  | "signature.manage"
  | "audit.view";

/**
 * Matriz (secção 7 do pedido):
 *  administrador = José Leiria · gestor = Nelson Rodrigues · financeiro = Saraiva · morador · porteiro
 */
const MATRIX: Record<Permission, Role[]> = {
  "executive.view": ["administrador", "gestor"],
  "finance.view": ["administrador", "financeiro", "gestor"],
  "finance.limited": ["administrador", "financeiro", "gestor"],
  "reports.executive": ["administrador", "gestor"],
  "reports.financial": ["administrador", "financeiro", "gestor"],
  "reports.financial_limited": ["administrador", "financeiro", "gestor"],
  "reports.operational": ["administrador", "gestor"],
  // cadastro de blocos e de fracções (configuração inicial do condomínio)
  "blocks.manage": ["administrador", "gestor", "configurador"],
  "apartments.manage": ["administrador", "gestor", "configurador"],
  // consulta do cadastro (fracções, titulares, ocupantes) SEM valores financeiros
  "cadastre.view": ["administrador", "gestor", "financeiro", "configurador"],
  // correcção dos dados cadastrais dos moradores (sem mudar o vínculo de um morador existente a outra fracção)
  "residents.cadastre": ["administrador", "gestor", "configurador"],
  // conteúdo do site público: editar rascunhos e publicar
  "site.content.edit": ["administrador", "gestor", "configurador"],
  "site.content.publish": ["administrador", "gestor", "configurador"],
  "residents.manage": ["administrador", "gestor"],
  "residents.view": ["administrador", "gestor", "financeiro"],
  // pedidos de acesso (auto-cadastro): os mesmos perfis que gerem moradores
  "access.requests": ["administrador", "gestor"],
  // Gestor Financeiro sem Quotas, Pagamentos, Pagamento presencial, Comprovativos e Conta corrente
  // (nem por URL directa nem por API): ver docs/DECLARACOES-E-MENU-FINANCEIRO.md
  "quotas.manage": ["administrador", "gestor"],
  "payments.review": ["administrador", "gestor"],
  "payments.register": ["administrador", "gestor"],
  "payments.submit": ["morador"],
  "receipts.issue": ["administrador", "gestor"],
  "accounts.view": ["administrador", "gestor"],
  // aprovar, pagar, anular e eliminar despesas
  "expenses.manage": ["financeiro", "gestor"],
  "expenses.view": ["administrador", "financeiro", "gestor", "assistente"],
  // lançar e corrigir despesas (incluindo as já pagas que constam do mapa mensal)
  "expenses.record": ["financeiro", "gestor", "assistente"],
  // completar a lista aprovada de famílias e subfamílias
  "expenses.classes": ["administrador", "gestor", "financeiro"],
  // Gestão de Pessoal: fichas dos trabalhadores (sem valores salariais)
  // Gestor Financeiro: consulta de trabalhadores e folhas (sem criar, alterar nem validar)
  "staff.view": ["administrador", "gestor", "assistente", "financeiro"],
  "staff.manage": ["administrador", "gestor", "assistente"],
  // folhas salariais (detalhe salarial individual) — perfis aprovados; o Gestor Financeiro só vê o total pago em Despesas
  "payroll.view": ["administrador", "gestor", "assistente", "financeiro"],
  "payroll.manage": ["administrador", "gestor", "assistente"],
  "payroll.validate": ["administrador", "gestor"],
  "notices.publish": ["administrador", "gestor"],
  "notices.view": ["administrador", "gestor", "financeiro", "morador"],
  "circulars.issue": ["administrador", "gestor"],
  "circulars.view_all": ["administrador", "gestor", "financeiro"],
  "visits.create": ["morador"],
  "visits.view_all": ["administrador", "gestor", "porteiro"],
  "visits.check": ["porteiro"],
  "occurrences.manage": ["gestor"],
  "occurrences.supervise": ["administrador", "gestor"],
  "occurrences.view": ["administrador", "gestor", "financeiro"],
  "occurrences.report": ["morador", "gestor"],
  "elevators.manage": ["gestor"],
  "elevators.view": ["administrador", "gestor", "morador"],
  "operations.manage": ["gestor"],
  "operations.view": ["administrador", "gestor"],
  "halls.manage": ["administrador", "gestor"],
  "reservations.request": ["morador"],
  "reservations.validate": ["financeiro", "gestor"],
  "reservations.view_all": ["administrador", "gestor", "financeiro"],
  "reservations.events": ["porteiro", "administrador", "gestor"],
  "moveout.request": ["morador"],
  "moveout.view_all": ["administrador", "gestor", "financeiro"],
  "moveout.financial": ["financeiro", "gestor"],
  "moveout.operational": ["gestor"],
  "moveout.authorize": ["gestor", "financeiro"],
  "moveout.complete": ["administrador", "gestor", "financeiro"],
  "moveout.authorized_view": ["porteiro"],
  "charges.propose": ["gestor", "financeiro"],
  "charges.confirm": ["administrador", "gestor"],
  "documents.manage": ["administrador", "gestor"],
  "settings.manage": ["administrador", "gestor"],
  // Gestão de Utilizadores: Nelson gere contas operacionais, de moradores e de portaria; José gere todas
  "users.manage": ["administrador", "gestor"],
  "users.manage_privileged": ["administrador"],
  "data.import": ["administrador", "gestor"],
  // proprietários e inquilinos (titularidade separada da residência)
  "holders.manage": ["administrador", "gestor", "configurador"],
  "suppliers.manage": ["administrador", "gestor", "financeiro", "assistente"],
  "budget.view": ["administrador", "gestor", "financeiro"],
  "budget.manage": ["administrador", "gestor", "financeiro"],
  "revenues.manage": ["administrador", "gestor", "financeiro"],
  // declarações do condomínio: o morador pede; a gestão analisa, assina e emite
  "declarations.request": ["morador"],
  "declarations.manage": ["administrador", "gestor"],
  "declarations.sign": ["administrador", "gestor"],
  "signature.manage": ["administrador", "gestor"],
  // auditoria: consulta apenas — não existe operação de eliminação para nenhum perfil
  "audit.view": ["administrador", "gestor"],
};

export function can(role: Role | undefined | null, permission: Permission) {
  return !!role && MATRIX[permission].includes(role);
}

export class PermissionError extends Error {
  constructor(permission: Permission) {
    super(`Operação não autorizada para este perfil (${permission}).`);
    this.name = "PermissionError";
  }
}

export const permissionMatrix = MATRIX;
