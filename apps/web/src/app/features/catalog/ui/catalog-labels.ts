import type {
  PriceSource,
  PriceType,
  RateBasis,
  SupplierKind,
  UsageMode,
} from '@buildflow/contracts';

export const SUPPLIER_KIND_LABELS: Record<SupplierKind, string> = {
  supplier: $localize`Anyagszállító`,
  subcontractor: $localize`Alvállalkozó`,
  rental: $localize`Gépkölcsönző`,
  service: $localize`Szolgáltató`,
};

export const PRICE_TYPE_LABELS: Record<PriceType, string> = {
  purchase: $localize`Beszerzési`,
  selling: $localize`Eladási`,
};

export const PRICE_SOURCE_LABELS: Record<PriceSource, string> = {
  manual: $localize`Kézi`,
  receipt: $localize`Bevételezés`,
  expense: $localize`Számla`,
  import: $localize`Import`,
};

export const RATE_BASIS_LABELS: Record<RateBasis, string> = {
  hour: $localize`óra`,
  day: $localize`nap`,
  unit: $localize`alkalom`,
};

export const USAGE_MODE_LABELS: Record<UsageMode, string> = {
  per_unit: $localize`egységenként`,
  fixed: $localize`tételenként fix`,
};
