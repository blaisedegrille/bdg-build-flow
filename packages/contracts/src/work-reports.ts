/**
 * Phase 5a: work reports (docs/architecture.md 4.11, W6). Hourly costs and posted amounts
 * are null for users without finance.read or work-reports.approve.
 */

export const WORK_REPORT_STATUSES = ['draft', 'submitted', 'approved', 'rejected'] as const;
export type WorkReportStatus = (typeof WORK_REPORT_STATUSES)[number];

export interface WorkReportEntry {
  id: string;
  employee: { id: string; fullName: string };
  /** `HH:MM`, both or neither. */
  startTime: string | null;
  endTime: string | null;
  breakMinutes: number;
  hours: string;
  description: string | null;
  /** Set on approval. */
  hourlyCost: string | null;
  laborCost: string | null;
}

export interface WorkReportMaterial {
  id: string;
  material: { id: string; sku: string } | null;
  description: string;
  quantity: string;
  unitCode: string;
}

export interface WorkReportEquipmentUse {
  id: string;
  equipment: { id: string; internalCode: string; name: string };
  usageHours: string;
  /** Set on approval; null when the item has no internal hourly rate. */
  rate: string | null;
  cost: string | null;
}

export interface WorkReportSummary {
  id: string;
  reportNo: string;
  project: { id: string; projectNo: string; name: string };
  phase: { id: string; name: string } | null;
  reportDate: string;
  status: WorkReportStatus;
  description: string | null;
  totalHours: string;
  people: number;
  createdBy: { id: string; fullName: string } | null;
  submittedAt: string | null;
  /** Labour + equipment cost posted on approval; null when not visible. */
  postedCost: string | null;
}

export interface WorkReport extends WorkReportSummary {
  entries: WorkReportEntry[];
  materials: WorkReportMaterial[];
  equipment: WorkReportEquipmentUse[];
  reviewedAt: string | null;
  reviewedBy: { id: string; fullName: string } | null;
  rejectionReason: string | null;
  /** The current user may edit (draft or rejected, and theirs or with scope `all`). */
  editable: boolean;
  createdAt: string;
  updatedAt: string;
  version: number;
}

export interface WorkReportEntryInput {
  employeeId: string;
  startTime?: string | null;
  endTime?: string | null;
  breakMinutes?: number;
  /** Default: end − start − break. */
  hours?: string | null;
  description?: string | null;
}

export interface WorkReportMaterialInput {
  materialId?: string | null;
  description: string;
  quantity: string;
  unitCode: string;
}

export interface WorkReportEquipmentInput {
  equipmentId: string;
  usageHours: string;
}

export interface SaveWorkReportRequest {
  projectId: string;
  phaseId?: string | null;
  reportDate: string;
  description?: string | null;
  entries: WorkReportEntryInput[];
  materials?: WorkReportMaterialInput[];
  equipment?: WorkReportEquipmentInput[];
  /** Offline idempotency: a repeated create with the same ref returns the first report. */
  clientRef?: string | null;
  /** Create and submit in one step. */
  submit?: boolean;
  /** Required when updating. */
  version?: number;
}

export interface RejectWorkReportRequest {
  reason: string;
  version: number;
}

export interface ReopenWorkReportRequest {
  reason: string;
  version: number;
}

export interface WorkReportQuery {
  page?: number;
  pageSize?: number;
  status?: WorkReportStatus;
  projectId?: string;
  employeeId?: string;
  from?: string;
  to?: string;
  /** `true`: only the current user's own reports. */
  mine?: 'true';
}
