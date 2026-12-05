/**
 * Phase 3d: the commercial chain from estimate to quotation to project
 * (docs/architecture.md 4.0, W2, W4, W8).
 */
import type { QuotationKind } from './quotations.js';

export const QUOTATION_DETAIL_LEVELS = ['sections', 'items', 'lump_sum'] as const;
/** One quotation line per top-level section, per work item, or a single lump sum. */
export type QuotationDetailLevel = (typeof QUOTATION_DETAIL_LEVELS)[number];

export interface GenerateQuotationRequest {
  detail: QuotationDetailLevel;
  kind?: QuotationKind;
  /** Default: the estimate's name. */
  title?: string;
  /** Required when the estimate has no customer. */
  customerId?: string | null;
  /** Default: the estimate's project. */
  projectId?: string | null;
}

export const BUDGET_CATEGORIES = [
  'material',
  'labor',
  'equipment',
  'subcontract',
  'other',
  'overhead',
] as const;
export type BudgetCategory = (typeof BUDGET_CATEGORIES)[number];

export const BUDGET_SOURCES = ['cost_estimate', 'quotation', 'manual'] as const;
export type BudgetSource = (typeof BUDGET_SOURCES)[number];

export interface BudgetLine {
  phase: { id: string; name: string } | null;
  category: BudgetCategory;
  amountNet: string;
}

export interface ProjectBudgetRef {
  id: string;
  versionNo: number;
  status: 'active' | 'superseded';
  total: string;
  createdAt: string;
}

export interface ProjectBudget extends ProjectBudgetRef {
  sourceType: BudgetSource;
  sourceEstimate: { id: string; estimateNo: string; revisionNo: number } | null;
  sourceQuotation: { id: string; quotationNo: string; revisionNo: number } | null;
  reason: string | null;
  createdBy: { id: string; fullName: string } | null;
  byCategory: Record<BudgetCategory, string>;
  lines: BudgetLine[];
}

export interface ContractQuotation {
  id: string;
  quotationNo: string;
  kind: QuotationKind;
  title: string;
  netTotal: string;
  acceptedAt: string | null;
}

export interface ContractValue {
  /** The accepted original quotation's net total. */
  original: string;
  changeOrders: string;
  reductions: string;
  /** Original + change orders − reductions. */
  current: string;
  quotations: ContractQuotation[];
}

export interface MaterialRequirement {
  id: string;
  phase: { id: string; name: string } | null;
  material: { id: string; sku: string } | null;
  name: string;
  unitCode: string;
  plannedQty: string;
  /** Internal. */
  plannedUnitCost: string | null;
  plannedTotal: string | null;
}

/**
 * GET /projects/:id/commercials. Each part is null when the user lacks its permission:
 * contract (quotations.read), budget (cost-estimation.view-internal), requirements
 * (inventory.read).
 */
export interface ProjectCommercials {
  contract: ContractValue | null;
  budget: ProjectBudget | null;
  budgets: ProjectBudgetRef[];
  requirements: MaterialRequirement[] | null;
}
