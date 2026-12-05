/**
 * Phase 5c: outgoing invoices and payments (docs/architecture.md 4.12, W9). Invoices are
 * issued in an invoicing program and recorded here; amounts are computed by the server.
 */
import type { PaymentStatus } from './expenses.js';

export const INVOICE_KINDS = ['advance', 'partial', 'final', 'other'] as const;
export type InvoiceKind = (typeof INVOICE_KINDS)[number];

export const INVOICE_STATUSES = ['draft', 'issued', 'cancelled'] as const;
export type InvoiceStatus = (typeof INVOICE_STATUSES)[number];

export const PAYMENT_METHODS = ['transfer', 'cash', 'card', 'other'] as const;
export type PaymentMethod = (typeof PAYMENT_METHODS)[number];

export interface Payment {
  id: string;
  direction: 'incoming' | 'outgoing';
  amount: string;
  paidOn: string;
  method: PaymentMethod;
  reference: string | null;
  notes: string | null;
  /** Set on a reversal row; the reversed payment has `reversed: true`. */
  reversalOfId: string | null;
  reversed: boolean;
  createdAt: string;
  createdBy: { id: string; fullName: string } | null;
}

export interface InvoiceSummary {
  id: string;
  invoiceNumber: string;
  project: { id: string; projectNo: string; name: string };
  customer: { id: string; name: string };
  kind: InvoiceKind;
  issueDate: string;
  dueDate: string;
  net: string;
  vat: string;
  gross: string;
  paid: string;
  outstanding: string;
  status: InvoiceStatus;
  paymentStatus: PaymentStatus;
  overdue: boolean;
}

export interface Invoice extends InvoiceSummary {
  description: string | null;
  fulfilmentDate: string | null;
  vatRate: { id: string; code: string; percent: string };
  provider: 'manual' | 'szamlazz_hu' | 'billingo';
  externalUrl: string | null;
  payments: Payment[];
  cancelledAt: string | null;
  cancelReason: string | null;
  createdAt: string;
  createdBy: { id: string; fullName: string } | null;
  version: number;
}

export interface SaveInvoiceRequest {
  invoiceNumber: string;
  projectId: string;
  kind: InvoiceKind;
  description?: string | null;
  issueDate: string;
  fulfilmentDate?: string | null;
  dueDate: string;
  net: string;
  vatRateId: string;
  externalUrl?: string | null;
  /** Required when updating. */
  version?: number;
}

export interface CancelInvoiceRequest {
  reason: string;
  version: number;
}

export interface RecordPaymentRequest {
  amount: string;
  paidOn: string;
  method: PaymentMethod;
  reference?: string | null;
  notes?: string | null;
}

export interface ReversePaymentRequest {
  reason: string;
}

export interface InvoiceQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  status?: InvoiceStatus;
  paymentStatus?: PaymentStatus;
  projectId?: string;
  customerId?: string;
  /** `true`: issued, not fully paid and past due. */
  overdue?: 'true';
}

/** A project's income (W9), net unless named gross. */
export interface ProjectIncome {
  invoicedNet: string;
  invoicedGross: string;
  received: string;
  /** Invoiced gross − received. */
  outstanding: string;
  /** Contract value − invoiced net; null without a contract. */
  notInvoicedNet: string | null;
  overdueGross: string;
}

/** Profitability (W10), all net. Null figures where the input is missing. */
export interface Profitability {
  contractValue: string | null;
  plannedCost: string | null;
  actualCost: string;
  /** Contract − planned cost. */
  estimatedProfit: string | null;
  /** Contract − actual cost ("to date" until the project is closed). */
  actualProfit: string | null;
  /** Percent of the contract value, 1 decimal. */
  estimatedMargin: string | null;
  actualMargin: string | null;
  closed: boolean;
}
