/**
 * Phase 4a: warehouses, stock, movements, reservations and the project cost ledger
 * (docs/architecture.md 4.0, 4.9, 4.12, W5). Costs and values are null for users who may
 * see quantities only (without finance.read or inventory.manage).
 */
export interface Warehouse {
  id: string;
  code: string;
  name: string;
  address: string | null;
  isDefault: boolean;
  isActive: boolean;
  notes: string | null;
  version: number;
}

export interface SaveWarehouseRequest {
  code: string;
  name: string;
  address?: string | null;
  isDefault?: boolean;
  isActive?: boolean;
  notes?: string | null;
}
export type UpdateWarehouseRequest = Partial<SaveWarehouseRequest> & { version: number };

export const MOVEMENT_TYPES = [
  'opening',
  'receipt',
  'issue_to_project',
  'return_from_project',
  'transfer_out',
  'transfer_in',
  'adjustment_in',
  'adjustment_out',
  'waste',
] as const;
export type MovementType = (typeof MOVEMENT_TYPES)[number];

/** Movement types that need inventory.adjust. */
export const ADJUSTMENT_TYPES = ['opening', 'adjustment_in', 'adjustment_out', 'waste'] as const;
export type AdjustmentType = (typeof ADJUSTMENT_TYPES)[number];

export const ADJUSTMENT_REASONS = [
  'stocktake',
  'damaged',
  'expired',
  'lost',
  'correction',
  'other',
] as const;
export type AdjustmentReason = (typeof ADJUSTMENT_REASONS)[number];

export interface MaterialRef {
  id: string;
  sku: string;
  name: string;
  unitCode: string;
}

export interface WarehouseRef {
  id: string;
  code: string;
  name: string;
}

export interface StockRow {
  material: MaterialRef;
  warehouse: WarehouseRef;
  qtyOnHand: string;
  qtyReserved: string;
  /** On hand − reserved. */
  qtyAvailable: string;
  minStockLevel: string | null;
  /** Total on hand of the material in all warehouses is below its minimum level. */
  belowMinimum: boolean;
  avgUnitCost: string | null;
  stockValue: string | null;
}

export interface StockQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  warehouseId?: string;
  materialId?: string;
  belowMinimum?: boolean;
  /** Include rows with nothing on hand or reserved. */
  includeEmpty?: boolean;
}

export interface InventoryMovement {
  id: string;
  movementNo: string;
  type: MovementType;
  material: MaterialRef;
  warehouse: WarehouseRef;
  qtyDelta: string;
  qtyAfter: string;
  unitCost: string | null;
  totalCost: string | null;
  project: { id: string; projectNo: string; name: string } | null;
  phase: { id: string; name: string } | null;
  supplier: { id: string; name: string } | null;
  reservationId: string | null;
  transferGroupId: string | null;
  reasonCode: AdjustmentReason | null;
  documentRef: string | null;
  notes: string | null;
  occurredAt: string;
  createdBy: { id: string; fullName: string } | null;
}

interface MovementCommon {
  /** Default: now. Back-dating is limited to 31 days. */
  occurredAt?: string;
  notes?: string | null;
  documentRef?: string | null;
}

export interface ReceiptRequest extends MovementCommon {
  warehouseId: string;
  supplierId?: string | null;
  lines: { materialId: string; quantity: string; unitCost: string }[];
  /** Record the unit costs as the materials' current purchase prices (default true). */
  updatePrices?: boolean;
}

export interface IssueRequest extends MovementCommon {
  warehouseId: string;
  projectId: string;
  phaseId?: string | null;
  lines: { materialId: string; quantity: string; reservationId?: string | null }[];
}

export interface ReturnRequest extends MovementCommon {
  warehouseId: string;
  projectId: string;
  phaseId?: string | null;
  lines: { materialId: string; quantity: string }[];
}

export interface TransferRequest extends MovementCommon {
  fromWarehouseId: string;
  toWarehouseId: string;
  lines: { materialId: string; quantity: string }[];
}

export interface AdjustmentRequest extends MovementCommon {
  warehouseId: string;
  type: AdjustmentType;
  reasonCode: AdjustmentReason;
  /** unitCost: required for opening stock; incoming corrections default to the average. */
  lines: { materialId: string; quantity: string; unitCost?: string | null }[];
}

export interface MovementBatch {
  movements: InventoryMovement[];
}

export interface MovementQuery {
  page?: number;
  pageSize?: number;
  materialId?: string;
  warehouseId?: string;
  projectId?: string;
  type?: MovementType;
}

export const RESERVATION_STATUSES = ['active', 'fulfilled', 'released'] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];

export interface MaterialReservation {
  id: string;
  project: { id: string; projectNo: string; name: string };
  phase: { id: string; name: string } | null;
  material: MaterialRef;
  warehouse: WarehouseRef;
  qtyReserved: string;
  qtyFulfilled: string;
  status: ReservationStatus;
  requirementId: string | null;
  notes: string | null;
  createdAt: string;
  version: number;
}

export interface CreateReservationRequest {
  projectId: string;
  phaseId?: string | null;
  materialId: string;
  warehouseId: string;
  quantity: string;
  requirementId?: string | null;
  notes?: string | null;
}

/** Cost categories of actual costs; "overhead" exists only in budgets. */
export const COST_CATEGORIES = ['material', 'labor', 'equipment', 'subcontract', 'other'] as const;
export type CostCategory = (typeof COST_CATEGORIES)[number];

export const COST_SOURCES = [
  'inventory_movement',
  'work_report_entry',
  'work_report_equipment',
  'expense_line',
  'equipment_service',
  'manual_adjustment',
] as const;
export type CostSource = (typeof COST_SOURCES)[number];

export interface CostEntry {
  id: string;
  costDate: string;
  category: CostCategory;
  /** Signed: returns and reversals are negative. */
  amountNet: string;
  phase: { id: string; name: string } | null;
  material: MaterialRef | null;
  quantity: string | null;
  unitCode: string | null;
  employee: { id: string; fullName: string } | null;
  sourceType: CostSource;
  sourceId: string;
  reversalOfId: string | null;
  /** A later entry reverses this one. */
  reversed: boolean;
  description: string;
  createdAt: string;
  createdBy: { id: string; fullName: string } | null;
}

export interface CostEntryQuery {
  page?: number;
  pageSize?: number;
  category?: CostCategory;
  phaseId?: string;
}

export interface ManualCostRequest {
  costDate: string;
  category: CostCategory;
  /** Signed; not zero. */
  amountNet: string;
  phaseId?: string | null;
  description: string;
}

export interface ReverseCostRequest {
  reason: string;
}

export interface ActualCosts {
  byCategory: Record<CostCategory, string>;
  total: string;
}
