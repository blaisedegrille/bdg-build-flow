import type { ProjectStatusCategory, UnitDimension, VatKind } from '@buildflow/contracts';

export const DIMENSION_LABELS: Record<UnitDimension, string> = {
  count: $localize`Darab`,
  length: $localize`Hossz`,
  area: $localize`Terület`,
  volume: $localize`Térfogat`,
  mass: $localize`Tömeg`,
  time: $localize`Idő`,
  lump_sum: $localize`Átalány`,
};

export const VAT_KIND_LABELS: Record<VatKind, string> = {
  standard: $localize`Általános`,
  reduced: $localize`Kedvezményes`,
  zero: $localize`0%-os`,
  exempt: $localize`Adómentes`,
  reverse_charge: $localize`Fordított adózás`,
};

export const STATUS_CATEGORY_LABELS: Record<ProjectStatusCategory, string> = {
  lead: $localize`Érdeklődés`,
  pre_contract: $localize`Szerződés előtt`,
  contracted: $localize`Szerződött`,
  active: $localize`Folyamatban`,
  on_hold: $localize`Felfüggesztve`,
  closed: $localize`Lezárva`,
  cancelled: $localize`Meghiúsult`,
};
