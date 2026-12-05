import type { CustomerType, PhaseStatus, Priority, TaskStatus } from '@buildflow/contracts';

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
