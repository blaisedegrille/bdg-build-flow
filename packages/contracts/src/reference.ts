import type { DecimalString } from './api.js';

export const UNIT_DIMENSIONS = [
  'count',
  'length',
  'area',
  'volume',
  'mass',
  'time',
  'lump_sum',
] as const;
export type UnitDimension = (typeof UNIT_DIMENSIONS)[number];

export interface Unit {
  id: string;
  code: string;
  name: string;
  symbol: string;
  dimension: UnitDimension;
  allowsDecimal: boolean;
  isActive: boolean;
  version: number;
}

export type CreateUnitRequest = Omit<Unit, 'id' | 'version' | 'isActive'> & { isActive?: boolean };
export type UpdateUnitRequest = Partial<Omit<Unit, 'id' | 'version' | 'code'>> & {
  version: number;
};

/**
 * VAT kinds. Hungarian construction work is often reverse charge (FAD, fordított adózás):
 * the invoice shows no VAT and the buyer pays it, so VAT is more than a percentage.
 */
export const VAT_KINDS = ['standard', 'reduced', 'zero', 'exempt', 'reverse_charge'] as const;
export type VatKind = (typeof VAT_KINDS)[number];

export interface VatRate {
  id: string;
  code: string;
  label: string;
  /** Percent, e.g. "27.0000". Zero for exempt and reverse-charge kinds. */
  ratePercent: DecimalString;
  kind: VatKind;
  validFrom: string | null;
  validTo: string | null;
  isActive: boolean;
  version: number;
}

export type CreateVatRateRequest = Omit<VatRate, 'id' | 'version' | 'isActive'> & {
  isActive?: boolean;
};
export type UpdateVatRateRequest = Partial<
  Omit<VatRate, 'id' | 'version' | 'code' | 'kind' | 'ratePercent'>
> & {
  version: number;
};

/** Fixed categories the code relies on; status names and colours are configurable. */
export const PROJECT_STATUS_CATEGORIES = [
  'lead',
  'pre_contract',
  'contracted',
  'active',
  'on_hold',
  'closed',
  'cancelled',
] as const;
export type ProjectStatusCategory = (typeof PROJECT_STATUS_CATEGORIES)[number];

export interface ProjectStatus {
  id: string;
  key: string;
  name: string;
  category: ProjectStatusCategory;
  color: string;
  sortOrder: number;
  isSystem: boolean;
  isActive: boolean;
  version: number;
}

export type CreateProjectStatusRequest = Pick<
  ProjectStatus,
  'key' | 'name' | 'category' | 'color'
> & {
  sortOrder?: number;
};
export type UpdateProjectStatusRequest = Partial<
  Pick<ProjectStatus, 'name' | 'color' | 'sortOrder' | 'isActive'>
> & {
  version: number;
};

export interface ActivityLogEntry {
  id: string;
  occurredAt: string;
  actor: { id: string; fullName: string } | null;
  action: string;
  entityType: string;
  entityId: string | null;
  projectId: string | null;
  summary: string;
  changes: Record<string, { from: unknown; to: unknown }> | null;
}
