/**
 * Cost estimates (Phase 3c): a logical estimate plus revisions; a finalized revision never
 * changes. Every figure is calculated on the server. Fields marked "internal" are null for
 * users without `cost-estimation.view-internal`; selling prices are always present.
 */
import type { RateBasis, UsageMode } from './catalog.js';

export const ESTIMATE_STATUSES = ['draft', 'finalized', 'superseded', 'archived'] as const;
export type EstimateStatus = (typeof ESTIMATE_STATUSES)[number];

export const PRICING_MODES = ['components', 'manual'] as const;
export type PricingMode = (typeof PRICING_MODES)[number];

export const ESTIMATE_PRICE_SOURCES = ['catalog', 'supplier', 'manual'] as const;
export type EstimatePriceSource = (typeof ESTIMATE_PRICE_SOURCES)[number];

export const ADDITION_KINDS = [
  'indirect',
  'overhead',
  'transport',
  'waste_management',
  'logistics',
  'administrative',
  'risk',
  'profit',
] as const;
export type AdditionKind = (typeof ADDITION_KINDS)[number];

export const COST_CLASSES = ['indirect', 'overhead', 'profit'] as const;
export type CostClass = (typeof COST_CLASSES)[number];

/** Which class each kind of addition counts towards (spec 10.7: direct, indirect, overhead, profit). */
export const ADDITION_COST_CLASS: Record<AdditionKind, CostClass> = {
  indirect: 'indirect',
  transport: 'indirect',
  waste_management: 'indirect',
  logistics: 'indirect',
  administrative: 'indirect',
  overhead: 'overhead',
  risk: 'overhead',
  profit: 'profit',
};

export const ADDITION_METHODS = ['percent', 'fixed'] as const;
export type AdditionMethod = (typeof ADDITION_METHODS)[number];

export const ADDITION_BASES = [
  'direct',
  'material',
  'labor',
  'equipment',
  'running_total',
] as const;
export type AdditionBase = (typeof ADDITION_BASES)[number];

export interface CostEstimateSummary {
  id: string;
  estimateNo: string;
  name: string;
  status: EstimateStatus;
  customer: { id: string; name: string } | null;
  project: { id: string; projectNo: string; name: string } | null;
  revisionNo: number;
  currency: string;
  netPrice: string;
  grossPrice: string;
  /** Internal. */
  totalCost: string | null;
  updatedAt: string;
}

export interface EstimateMaterialLine {
  id: string;
  materialId: string | null;
  sku: string | null;
  name: string;
  unitCode: string;
  normQty: string;
  wastePct: string;
  requiredQty: string;
  /** Internal. */
  unitPrice: string | null;
  priceSource: EstimatePriceSource;
  supplier: { id: string; name: string } | null;
  priceCapturedAt: string;
  /** Internal. */
  totalCost: string | null;
}

export interface EstimateLaborLine {
  id: string;
  laborCategoryId: string | null;
  name: string;
  normHours: string;
  totalHours: string;
  /** Internal. */
  hourlyRate: string | null;
  /** Internal. */
  totalCost: string | null;
}

export interface EstimateEquipmentLine {
  id: string;
  rateCardId: string | null;
  name: string;
  rateBasis: RateBasis;
  usageMode: UsageMode;
  usageQty: string;
  usageTotal: string;
  /** Internal. */
  rate: string | null;
  /** Internal. */
  totalCost: string | null;
}

export interface EstimateItem {
  id: string;
  sectionId: string;
  code: string | null;
  name: string;
  description: string | null;
  unitId: string | null;
  unitCode: string;
  quantity: string;
  pricingMode: PricingMode;
  templateId: string | null;
  notes: string | null;
  laborHours: string;
  /** laborHours ÷ quantity (6 places). */
  laborHoursPerUnit: string;
  /** Internal unit and total costs by category. */
  unitLaborCost: string | null;
  unitMaterialCost: string | null;
  unitMachineCost: string | null;
  unitAdditionalCost: string | null;
  totalLaborCost: string | null;
  totalMaterialCost: string | null;
  totalMachineCost: string | null;
  totalAdditionalCost: string | null;
  totalCost: string | null;
  /** Customer-facing: direct cost plus its share of additions. */
  sellingUnitPrice: string;
  sellingTotal: string;
  materials: EstimateMaterialLine[];
  labor: EstimateLaborLine[];
  equipment: EstimateEquipmentLine[];
}

export interface EstimateSection {
  id: string;
  code: string | null;
  name: string;
  workCategoryId: string | null;
  sortOrder: number;
  /** Internal: Σ direct cost of the items. */
  subtotal: string | null;
  sellingTotal: string;
  items: EstimateItem[];
}

export interface CostAddition {
  id: string;
  kind: AdditionKind;
  costClass: CostClass;
  label: string;
  method: AdditionMethod;
  base: AdditionBase;
  percent: string | null;
  fixedAmount: string | null;
  calculatedAmount: string;
}

export interface EstimateRevisionRef {
  id: string;
  revisionNo: number;
  status: EstimateStatus;
  netPrice: string;
  finalizedAt: string | null;
}

export interface EstimateTotals {
  materialCost: string;
  laborCost: string;
  equipmentCost: string;
  otherDirectCost: string;
  directCost: string;
  indirectCost: string;
  overheadCost: string;
  totalCost: string;
  profit: string;
}

export interface EstimateRevision {
  id: string;
  revisionNo: number;
  status: EstimateStatus;
  currency: string;
  vatRateId: string | null;
  vatRatePercent: string;
  notes: string | null;
  /** Internal; null without view-internal. */
  totals: EstimateTotals | null;
  /** Internal; empty without view-internal. */
  additions: CostAddition[];
  netPrice: string;
  vatAmount: string;
  grossPrice: string;
  totalLaborHours: string;
  calcEngineVersion: string;
  calculatedAt: string;
  finalizedAt: string | null;
  finalizedBy: { id: string; fullName: string } | null;
  sections: EstimateSection[];
  version: number;
}

export interface CostEstimate {
  id: string;
  estimateNo: string;
  name: string;
  status: EstimateStatus;
  customer: { id: string; name: string } | null;
  project: { id: string; projectNo: string; name: string } | null;
  currentRevisionId: string;
  revisions: EstimateRevisionRef[];
  /** The revision asked for (default: the current one). */
  revision: EstimateRevision;
  /** False when the user sees the customer-facing view only. */
  internal: boolean;
  createdAt: string;
  updatedAt: string;
}

// Requests ----------------------------------------------------------------------------------

export interface CreateCostEstimateRequest {
  name: string;
  customerId?: string | null;
  projectId?: string | null;
  vatRateId?: string | null;
  notes?: string | null;
}

/** Every editing request carries the draft revision's version (optimistic locking). */
export interface RevisionVersioned {
  version: number;
}

export interface UpdateCostEstimateRequest extends RevisionVersioned {
  name?: string;
  customerId?: string | null;
  projectId?: string | null;
  vatRateId?: string | null;
  notes?: string | null;
}

export interface SaveSectionRequest extends RevisionVersioned {
  code?: string | null;
  name: string;
  workCategoryId?: string | null;
}

export interface MoveRequest extends RevisionVersioned {
  direction: 'up' | 'down';
}

export interface EstimateMaterialInput {
  materialId?: string | null;
  /** Required without materialId. */
  name?: string;
  unitCode?: string;
  normQty: string;
  wastePct?: string;
  supplierId?: string | null;
  /** Omitted: the current catalogue (or supplier) price is copied. */
  unitPrice?: string | null;
}

export interface EstimateLaborInput {
  laborCategoryId?: string | null;
  name?: string;
  normHours: string;
  /** Omitted: the category's rate valid today is copied. */
  hourlyRate?: string | null;
}

export interface EstimateEquipmentInput {
  rateCardId?: string | null;
  name?: string;
  rateBasis?: RateBasis;
  usageMode?: UsageMode;
  usageQty: string;
  /** Omitted: the rate card's rate is copied. */
  rate?: string | null;
}

export interface SaveItemRequest extends RevisionVersioned {
  sectionId: string;
  /** Copies name, unit, norms and current prices from the norm library (create only). */
  templateId?: string | null;
  code?: string | null;
  name?: string;
  description?: string | null;
  unitId?: string;
  quantity: string;
  pricingMode?: PricingMode;
  notes?: string | null;
  /** Manual mode: unit costs entered directly. */
  unitLaborCost?: string;
  unitMaterialCost?: string;
  unitMachineCost?: string;
  laborHoursPerUnit?: string;
  /** Both modes. */
  unitAdditionalCost?: string;
  /** Components mode; omitted on update keeps the current lines. */
  materials?: EstimateMaterialInput[];
  labor?: EstimateLaborInput[];
  equipment?: EstimateEquipmentInput[];
}

export interface CostAdditionInput {
  kind: AdditionKind;
  label?: string | null;
  method: AdditionMethod;
  base?: AdditionBase;
  percent?: string | null;
  fixedAmount?: string | null;
}

export interface SaveAdditionsRequest extends RevisionVersioned {
  additions: CostAdditionInput[];
}

export interface RefreshPricesRequest extends RevisionVersioned {
  materials: boolean;
  labor: boolean;
  equipment: boolean;
}
