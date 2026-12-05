import type { Address } from './company.js';

export const QUOTATION_STATUSES = [
  'draft',
  'sent',
  'viewed',
  'accepted',
  'rejected',
  'expired',
  'cancelled',
  'superseded',
] as const;
export type QuotationStatus = (typeof QUOTATION_STATUSES)[number];

/** `change_order` (pótmunka) and `reduction` always belong to a project. */
export const QUOTATION_KINDS = ['original', 'change_order', 'reduction'] as const;
export type QuotationKind = (typeof QUOTATION_KINDS)[number];

export const QUOTATION_ITEM_CATEGORIES = ['labor', 'material', 'service', 'other'] as const;
export type QuotationItemCategory = (typeof QUOTATION_ITEM_CATEGORIES)[number];

export const DISCOUNT_TYPES = ['none', 'percent', 'amount'] as const;
export type DiscountType = (typeof DISCOUNT_TYPES)[number];

/** Statuses waiting for the customer's answer. */
export const OPEN_QUOTATION_STATUSES: readonly QuotationStatus[] = ['sent', 'viewed'];

/** All decimal fields are strings ("12500.00"). */
export interface QuotationSummary {
  id: string;
  quotationNo: string;
  kind: QuotationKind;
  title: string;
  status: QuotationStatus;
  customer: { id: string; name: string };
  project: { id: string; projectNo: string; name: string } | null;
  revisionNo: number;
  currency: string;
  netTotal: string;
  grossTotal: string;
  issueDate: string;
  validUntil: string;
  /** Sent or viewed, and the validity date has passed. */
  isExpired: boolean;
  updatedAt: string;
}

export interface QuotationItem {
  id: string;
  sortOrder: number;
  category: QuotationItemCategory | null;
  description: string;
  quantity: string;
  unitId: string | null;
  unitCode: string;
  unitPrice: string;
  discountPercent: string;
  vatRateId: string | null;
  vatRateCode: string;
  vatRatePercent: string;
  /** Quantity × unit price, less the line discount. */
  netAmount: string;
  /** This line's share of the document discount. */
  documentDiscountAmount: string;
  /** VAT on (net amount − document discount share), rounded per line. */
  vatAmount: string;
  grossAmount: string;
}

export interface VatBreakdownRow {
  vatRateCode: string;
  vatRatePercent: string;
  netAmount: string;
  vatAmount: string;
  grossAmount: string;
}

export interface QuotationRevisionRef {
  id: string;
  revisionNo: number;
  status: QuotationStatus;
  netTotal: string;
  grossTotal: string;
  issueDate: string;
  sentAt: string | null;
}

export interface QuotationRevision extends QuotationRevisionRef {
  title: string;
  description: string | null;
  notes: string | null;
  paymentTerms: string | null;
  validUntil: string;
  currency: string;
  discountType: DiscountType;
  discountValue: string;
  /** Sum of line net amounts, before the document discount. */
  subtotal: string;
  discountTotal: string;
  vatTotal: string;
  items: QuotationItem[];
  vatBreakdown: VatBreakdownRow[];
  decidedAt: string | null;
  decidedBy: { id: string; fullName: string } | null;
  decisionNote: string | null;
  lockedAt: string | null;
  hasPdf: boolean;
  calcEngineVersion: string;
  /** The finalized estimate revision this one was generated from (Phase 3d). */
  sourceEstimate: QuotationEstimateSource | null;
  version: number;
}

export interface QuotationEstimateSource {
  estimateId: string;
  estimateNo: string;
  revisionId: string;
  revisionNo: number;
  /** The estimate's net price; the quotation may differ after later edits. */
  netPrice: string;
}

export interface Quotation {
  id: string;
  quotationNo: string;
  kind: QuotationKind;
  title: string;
  status: QuotationStatus;
  isExpired: boolean;
  customer: { id: string; name: string };
  project: { id: string; projectNo: string; name: string } | null;
  acceptedRevisionId: string | null;
  /** The revision asked for (default: the current one). */
  revision: QuotationRevision;
  currentRevisionId: string;
  revisions: QuotationRevisionRef[];
  createdAt: string;
  updatedAt: string;
}

export interface QuotationItemInput {
  category?: QuotationItemCategory | null;
  description: string;
  /** Decimal string, > 0. */
  quantity: string;
  unitId: string;
  /** Decimal string, ≥ 0. */
  unitPrice: string;
  discountPercent?: string;
  vatRateId: string;
}

export interface CreateQuotationRequest {
  customerId: string;
  projectId?: string | null;
  kind?: QuotationKind;
  title: string;
  description?: string | null;
  /** Defaults to today; valid until defaults from the company's validity days. */
  issueDate?: string;
  validUntil?: string;
  items?: QuotationItemInput[];
}

/** Saves the draft revision: the item list replaces the previous one. */
export interface UpdateQuotationDraftRequest {
  version: number;
  title?: string;
  description?: string | null;
  notes?: string | null;
  paymentTerms?: string | null;
  issueDate?: string;
  validUntil?: string;
  discountType?: DiscountType;
  discountValue?: string;
  items?: QuotationItemInput[];
  /** Only while no revision was sent. */
  projectId?: string | null;
}

export interface QuotationDecisionRequest {
  version: number;
  decision: 'accepted' | 'rejected';
  note?: string | null;
}

/** Customer and company data as printed on the sent quotation. */
export interface QuotationPartySnapshot {
  name: string;
  taxNumber: string | null;
  euVatNumber?: string | null;
  registrationNumber?: string | null;
  address: Partial<Address>;
  phone: string | null;
  email: string | null;
  bankAccount?: string | null;
  website?: string | null;
  contactName?: string | null;
}
