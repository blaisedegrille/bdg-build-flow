/**
 * Phase 5b: expenses (docs/architecture.md 4.12, W7). All amounts are decimal strings,
 * computed by the server; VAT is snapshotted per line.
 */
import type { CostCategory } from './inventory.js';
import type { Payment } from './invoices.js';

export const EXPENSE_STATUSES = ['draft', 'posted', 'voided'] as const;
export type ExpenseStatus = (typeof EXPENSE_STATUSES)[number];

export const PAYMENT_STATUSES = ['unpaid', 'partial', 'paid'] as const;
export type PaymentStatus = (typeof PAYMENT_STATUSES)[number];

export const EXPENSE_ALLOCATIONS = ['project', 'warehouse', 'overhead'] as const;
export type ExpenseAllocation = (typeof EXPENSE_ALLOCATIONS)[number];

export interface ExpenseLine {
  id: string;
  description: string;
  material: { id: string; sku: string; name: string } | null;
  quantity: string;
  unitCode: string;
  unitPriceNet: string;
  vatRate: { id: string; code: string; percent: string };
  net: string;
  vat: string;
  gross: string;
  allocation: ExpenseAllocation;
  project: { id: string; projectNo: string; name: string } | null;
  phase: { id: string; name: string } | null;
  warehouse: { id: string; name: string } | null;
  costCategory: CostCategory;
  /** The stock receipt a warehouse line created when posted. */
  movementId: string | null;
}

export interface ExpenseSummary {
  id: string;
  expenseNo: string;
  /** Supplier record, or `vendorName` for a seller without one. */
  supplier: { id: string; name: string } | null;
  vendorName: string | null;
  documentNumber: string | null;
  documentDate: string;
  dueDate: string | null;
  totalNet: string;
  totalVat: string;
  totalGross: string;
  status: ExpenseStatus;
  paymentStatus: PaymentStatus;
  /** Projects the lines are charged to. */
  projects: { id: string; projectNo: string }[];
}

export interface Expense extends ExpenseSummary {
  fulfilmentDate: string | null;
  currency: 'HUF';
  notes: string | null;
  lines: ExpenseLine[];
  postedAt: string | null;
  postedBy: { id: string; fullName: string } | null;
  voidedAt: string | null;
  voidedBy: { id: string; fullName: string } | null;
  voidReason: string | null;
  /** Net of reversals. */
  paid: string;
  outstanding: string;
  payments: Payment[];
  createdAt: string;
  createdBy: { id: string; fullName: string } | null;
  version: number;
}

export interface ExpenseLineInput {
  description: string;
  materialId?: string | null;
  quantity: string;
  /** Ignored for warehouse lines: the material's unit is used. */
  unitCode: string;
  unitPriceNet: string;
  vatRateId: string;
  allocation: ExpenseAllocation;
  projectId?: string | null;
  phaseId?: string | null;
  warehouseId?: string | null;
  /** Project lines; warehouse lines are always material. Default: material. */
  costCategory?: CostCategory;
}

export interface SaveExpenseRequest {
  supplierId?: string | null;
  vendorName?: string | null;
  documentNumber?: string | null;
  documentDate: string;
  fulfilmentDate?: string | null;
  dueDate?: string | null;
  notes?: string | null;
  lines: ExpenseLineInput[];
  /** Save and post in one step. */
  post?: boolean;
  /** Required when updating a draft. */
  version?: number;
}

export interface VoidExpenseRequest {
  reason: string;
  version: number;
}

export interface ExpenseQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: ExpenseStatus;
  paymentStatus?: PaymentStatus;
  supplierId?: string;
  projectId?: string;
  from?: string;
  to?: string;
}

/** Live amounts for the expense editor: the server does the arithmetic. */
export interface CalculateExpenseRequest {
  lines: { quantity: string; unitPriceNet: string; vatRateId: string }[];
}

export interface ExpenseAmounts {
  net: string;
  vat: string;
  gross: string;
}

export interface ExpenseCalculation {
  /** Per line; null where the line is incomplete or the VAT rate unknown. */
  lines: (ExpenseAmounts | null)[];
  totals: ExpenseAmounts;
}
