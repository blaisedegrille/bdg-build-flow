import type {
  AdjustmentReason,
  CostCategory,
  CostSource,
  MovementType,
  ReservationStatus,
} from '@buildflow/contracts';

export const MOVEMENT_TYPE_LABELS: Record<MovementType, string> = {
  opening: $localize`Nyitókészlet`,
  receipt: $localize`Bevételezés`,
  issue_to_project: $localize`Kiadás projektre`,
  return_from_project: $localize`Visszavét projektről`,
  transfer_out: $localize`Áthelyezés (ki)`,
  transfer_in: $localize`Áthelyezés (be)`,
  adjustment_in: $localize`Korrekció (+)`,
  adjustment_out: $localize`Korrekció (−)`,
  waste: $localize`Selejt`,
};

export const ADJUSTMENT_REASON_LABELS: Record<AdjustmentReason, string> = {
  stocktake: $localize`Leltáreltérés`,
  damaged: $localize`Sérült`,
  expired: $localize`Lejárt`,
  lost: $localize`Elveszett`,
  correction: $localize`Hibás rögzítés javítása`,
  other: $localize`Egyéb`,
};

export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  active: $localize`Aktív`,
  fulfilled: $localize`Teljesült`,
  released: $localize`Feloldva`,
};

export const RESERVATION_STATUS_COLORS: Record<ReservationStatus, string> = {
  active: '#1e88e5',
  fulfilled: '#43a047',
  released: '#757575',
};

export const COST_CATEGORY_LABELS: Record<CostCategory, string> = {
  material: $localize`Anyag`,
  labor: $localize`Munkadíj`,
  equipment: $localize`Gép`,
  subcontract: $localize`Alvállalkozó`,
  other: $localize`Egyéb`,
};

export const COST_SOURCE_LABELS: Record<CostSource, string> = {
  inventory_movement: $localize`Raktármozgás`,
  work_report_entry: $localize`Munkalap`,
  work_report_equipment: $localize`Munkalap (gép)`,
  expense_line: $localize`Költségszámla`,
  equipment_service: $localize`Gépszerviz`,
  manual_adjustment: $localize`Kézi`,
};
