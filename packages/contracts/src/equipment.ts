/**
 * Phase 4b: equipment register, assignments, maintenance plans and service records
 * (docs/architecture.md 4.10, W11). Purchase prices, internal rates and service costs are
 * null for users without finance.read or equipment.manage.
 */

export const EQUIPMENT_STATUSES = [
  'available',
  'assigned',
  'in_maintenance',
  'in_repair',
  'retired',
  'lost',
] as const;
export type EquipmentStatus = (typeof EQUIPMENT_STATUSES)[number];

/** Statuses that can be set by hand; the others follow assignments and service work. */
export const MANUAL_EQUIPMENT_STATUSES = ['available', 'retired', 'lost'] as const;
export type ManualEquipmentStatus = (typeof MANUAL_EQUIPMENT_STATUSES)[number];

export const EQUIPMENT_CONDITIONS = ['new', 'good', 'fair', 'poor', 'unusable'] as const;
export type EquipmentCondition = (typeof EQUIPMENT_CONDITIONS)[number];

export const SERVICE_KINDS = ['maintenance', 'repair', 'inspection', 'damage_report'] as const;
export type ServiceKind = (typeof SERVICE_KINDS)[number];

export const SERVICE_STATUSES = ['open', 'in_progress', 'done', 'cancelled'] as const;
export type ServiceStatus = (typeof SERVICE_STATUSES)[number];

export interface EquipmentCategory {
  id: string;
  parentId: string | null;
  name: string;
  defaultRateCard: { id: string; name: string } | null;
  sortOrder: number;
  equipmentCount: number;
  version: number;
}

export interface SaveEquipmentCategoryRequest {
  parentId?: string | null;
  name: string;
  defaultRateCardId?: string | null;
  sortOrder?: number;
  version?: number;
}

export interface AssignmentTarget {
  project: { id: string; projectNo: string; name: string } | null;
  employee: { id: string; fullName: string } | null;
}

export interface CurrentAssignment extends AssignmentTarget {
  id: string;
  assignedAt: string;
  expectedReturnAt: string | null;
  /** The expected return date has passed. */
  overdue: boolean;
}

export interface EquipmentSummary {
  id: string;
  internalCode: string;
  name: string;
  category: { id: string; name: string } | null;
  manufacturer: string | null;
  model: string | null;
  serialNumber: string | null;
  status: EquipmentStatus;
  condition: EquipmentCondition;
  currentAssignment: CurrentAssignment | null;
  /** The earliest due date of the active maintenance plans. */
  nextMaintenanceAt: string | null;
  maintenanceDue: boolean;
  /** Open or in-progress service records (damage reports, repairs…). */
  openServiceCount: number;
}

export interface Equipment extends EquipmentSummary {
  purchaseDate: string | null;
  purchasePrice: string | null;
  homeWarehouse: { id: string; name: string } | null;
  storageLocation: string | null;
  internalHourlyRate: string | null;
  internalDailyRate: string | null;
  /** Random identifier for a future QR label. */
  qrToken: string;
  notes: string | null;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface EquipmentAssignment extends AssignmentTarget {
  id: string;
  assignedAt: string;
  expectedReturnAt: string | null;
  returnedAt: string | null;
  conditionOut: EquipmentCondition;
  conditionIn: EquipmentCondition | null;
  transferredFromId: string | null;
  notes: string | null;
  returnNotes: string | null;
  createdBy: { id: string; fullName: string } | null;
}

export interface MaintenancePlan {
  id: string;
  name: string;
  intervalDays: number | null;
  intervalHours: number | null;
  lastDoneAt: string | null;
  nextDueAt: string | null;
  isActive: boolean;
  /** Active and due today or earlier. */
  due: boolean;
  notes: string | null;
  version: number;
}

export interface ServiceRecord {
  id: string;
  kind: ServiceKind;
  status: ServiceStatus;
  plan: { id: string; name: string } | null;
  reportedAt: string;
  performedAt: string | null;
  description: string;
  resolution: string | null;
  costNet: string | null;
  supplier: { id: string; name: string } | null;
  project: { id: string; projectNo: string; name: string } | null;
  performedBy: string | null;
  createdBy: { id: string; fullName: string } | null;
  version: number;
}

/** GET /equipment/:id: the item with its history. */
export interface EquipmentDetail extends Equipment {
  /** Newest first, at most 100. */
  assignments: EquipmentAssignment[];
  maintenancePlans: MaintenancePlan[];
  /** Newest first, at most 100. */
  serviceRecords: ServiceRecord[];
}

export interface CreateEquipmentRequest {
  internalCode: string;
  name: string;
  categoryId?: string | null;
  manufacturer?: string | null;
  model?: string | null;
  serialNumber?: string | null;
  purchaseDate?: string | null;
  purchasePrice?: string | null;
  condition?: EquipmentCondition;
  homeWarehouseId?: string | null;
  storageLocation?: string | null;
  internalHourlyRate?: string | null;
  internalDailyRate?: string | null;
  notes?: string | null;
}
export type UpdateEquipmentRequest = Partial<CreateEquipmentRequest> & { version: number };

export interface ChangeEquipmentStatusRequest {
  status: ManualEquipmentStatus;
  reason?: string | null;
  version: number;
}

/** Assign or transfer: a project, an employee, or both. */
export interface AssignEquipmentRequest {
  projectId?: string | null;
  employeeId?: string | null;
  expectedReturnAt?: string | null;
  /** Default: the item's current condition. */
  condition?: EquipmentCondition;
  notes?: string | null;
  version: number;
}

export interface ReturnEquipmentRequest {
  condition: EquipmentCondition;
  notes?: string | null;
  version: number;
}

export interface SaveMaintenancePlanRequest {
  name: string;
  intervalDays?: number | null;
  intervalHours?: number | null;
  lastDoneAt?: string | null;
  /** Default: last done + interval, or today + interval. */
  nextDueAt?: string | null;
  isActive?: boolean;
  notes?: string | null;
  version?: number;
}

export interface CreateServiceRecordRequest {
  kind: ServiceKind;
  description: string;
  planId?: string | null;
  /** Default `open`; `done` records finished work in one step. */
  status?: 'open' | 'in_progress' | 'done';
  performedAt?: string | null;
  resolution?: string | null;
  costNet?: string | null;
  supplierId?: string | null;
  /** The project the cost is charged to. */
  projectId?: string | null;
  performedBy?: string | null;
}

export interface UpdateServiceRecordRequest {
  status?: ServiceStatus;
  description?: string;
  performedAt?: string | null;
  resolution?: string | null;
  costNet?: string | null;
  supplierId?: string | null;
  projectId?: string | null;
  performedBy?: string | null;
  version: number;
}

export interface EquipmentQuery {
  page?: number;
  pageSize?: number;
  sort?: string;
  search?: string;
  categoryId?: string;
  status?: EquipmentStatus;
  projectId?: string;
  employeeId?: string;
  /** `true`: a maintenance plan is due within 7 days or overdue. */
  maintenanceDue?: 'true';
}
