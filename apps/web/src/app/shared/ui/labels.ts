import type {
  QuotationItemCategory,
  QuotationKind,
  QuotationStatus,
  CustomerType,
  PhaseStatus,
  Priority,
  TaskStatus,
} from '@buildflow/contracts';

export const PRIORITY_LABELS: Record<Priority, string> = {
  low: $localize`Alacsony`,
  normal: $localize`Normál`,
  high: $localize`Magas`,
  urgent: $localize`Sürgős`,
};

export const TASK_STATUS_LABELS: Record<TaskStatus, string> = {
  todo: $localize`Teendő`,
  in_progress: $localize`Folyamatban`,
  review: $localize`Ellenőrzésre vár`,
  completed: $localize`Kész`,
  cancelled: $localize`Elvetve`,
};

export const PHASE_STATUS_LABELS: Record<PhaseStatus, string> = {
  not_started: $localize`Nem kezdődött el`,
  in_progress: $localize`Folyamatban`,
  on_hold: $localize`Szünetel`,
  completed: $localize`Kész`,
};

export const CUSTOMER_TYPE_LABELS: Record<CustomerType, string> = {
  individual: $localize`Magánszemély`,
  company: $localize`Cég`,
};

/** Untyped lookup for template use on table rows (whose row type is `any`). */
export const label = (map: Record<string, string>, key: string | null | undefined): string =>
  (key && map[key]) || '';

export const QUOTATION_STATUS_LABELS: Record<QuotationStatus, string> = {
  draft: $localize`Tervezet`,
  sent: $localize`Kiküldve`,
  viewed: $localize`Megtekintve`,
  accepted: $localize`Elfogadva`,
  rejected: $localize`Elutasítva`,
  expired: $localize`Lejárt`,
  cancelled: $localize`Visszavonva`,
  superseded: $localize`Felülírva`,
};

/** Chip colours of quotation statuses. */
export const QUOTATION_STATUS_COLORS: Record<QuotationStatus, string> = {
  draft: '#757575',
  sent: '#1565c0',
  viewed: '#00838f',
  accepted: '#2e7d32',
  rejected: '#c62828',
  expired: '#8d6e63',
  cancelled: '#9e9e9e',
  superseded: '#9e9e9e',
};

export const QUOTATION_KIND_LABELS: Record<QuotationKind, string> = {
  original: $localize`Ajánlat`,
  change_order: $localize`Pótmunka`,
  reduction: $localize`Elmaradó munka`,
};

export const QUOTATION_ITEM_CATEGORY_LABELS: Record<QuotationItemCategory, string> = {
  labor: $localize`Munkadíj`,
  material: $localize`Anyag`,
  service: $localize`Szolgáltatás`,
  other: $localize`Egyéb`,
};
