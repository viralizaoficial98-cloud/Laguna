/** Tipos das respostas da API de Gestão de Pessoal (cliente). */
import type { PayrollCheck, PayrollLineView, PayrollValues } from "@/domain/payroll";

export interface Team {
  id: string;
  name: string;
  position: number;
  active: boolean;
}

export interface Worker {
  id: string;
  name: string;
  jobTitle: string;
  email?: string;
  phone?: string;
  teamId: string;
  teamName?: string;
  status: "activo" | "inactivo" | "suspenso";
  startDate?: string;
  endDate?: string;
  notes?: string;
  history: { at: string; by: string; text: string }[];
  createdAt: string;
  createdBy?: string;
}

export interface LinkedExpense {
  id: string;
  status: string;
  netAmount: number;
  paidAmount: number;
  paymentDate?: string;
  competence?: string;
  description: string;
}

export type Totals = PayrollValues & { employerCost: number; count: number };

export interface SheetSummary {
  id: string;
  year: number;
  month: number;
  teamId: string;
  teamName: string;
  status: "rascunho" | "validada";
  preparedBy?: string;
  validatedBy?: string;
  validatedAt?: string;
  totals: Totals;
  warnings: number;
  expense: LinkedExpense | null;
}

export interface SheetDetail {
  sheet: Omit<SheetSummary, "totals" | "warnings"> & { label: string; notes?: string; history: { at: string; by: string; text: string }[] };
  lines: (PayrollLineView & { checks: PayrollCheck[] })[];
  totals: Totals;
}

export const WORKER_STATUS_LABEL: Record<Worker["status"], string> = { activo: "Activo", inactivo: "Inactivo", suspenso: "Suspenso" };
