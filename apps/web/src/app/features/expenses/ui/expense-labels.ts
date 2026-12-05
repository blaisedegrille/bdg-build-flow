import type { ExpenseAllocation, ExpenseStatus, PaymentStatus } from '@buildflow/contracts';

export const EXPENSE_STATUS_LABELS: Record<ExpenseStatus, string> = {
  draft: $localize`Piszkozat`,
  posted: $localize`Könyvelve`,
  voided: $localize`Sztornózva`,
};

export const EXPENSE_STATUS_COLORS: Record<ExpenseStatus, string> = {
  draft: '#78909c',
  posted: '#2e7d32',
  voided: '#6d4c41',
};

export const PAYMENT_STATUS_LABELS: Record<PaymentStatus, string> = {
  unpaid: $localize`Fizetetlen`,
  partial: $localize`Részben fizetve`,
  paid: $localize`Fizetve`,
};

export const ALLOCATION_LABELS: Record<ExpenseAllocation, string> = {
  project: $localize`Projekt`,
  warehouse: $localize`Raktár`,
  overhead: $localize`Rezsi`,
};
