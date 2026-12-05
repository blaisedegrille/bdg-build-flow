import type {
  AdditionBase,
  AdditionKind,
  EstimatePriceSource,
  EstimateStatus,
} from '@buildflow/contracts';

export const ESTIMATE_STATUS_LABELS: Record<EstimateStatus, string> = {
  draft: $localize`Tervezet`,
  finalized: $localize`Végleges`,
  superseded: $localize`Lecserélt`,
  archived: $localize`Archivált`,
};

export const ESTIMATE_STATUS_COLORS: Record<EstimateStatus, string> = {
  draft: '#757575',
  finalized: '#2e7d32',
  superseded: '#9e9e9e',
  archived: '#8d6e63',
};

export const ADDITION_KIND_LABELS: Record<AdditionKind, string> = {
  indirect: $localize`Közvetett költség`,
  overhead: $localize`Rezsi`,
  transport: $localize`Szállítás`,
  waste_management: $localize`Hulladékkezelés`,
  logistics: $localize`Logisztika`,
  administrative: $localize`Adminisztráció`,
  risk: $localize`Kockázat`,
  profit: $localize`Nyereség`,
};

export const ADDITION_BASE_LABELS: Record<AdditionBase, string> = {
  direct: $localize`közvetlen költség`,
  material: $localize`anyagköltség`,
  labor: $localize`munkadíj`,
  equipment: $localize`gépköltség`,
  running_total: $localize`halmozott összeg`,
};

export const PRICE_SOURCE_LABELS: Record<EstimatePriceSource, string> = {
  catalog: $localize`katalógus`,
  supplier: $localize`szállítói ár`,
  manual: $localize`kézi`,
};
