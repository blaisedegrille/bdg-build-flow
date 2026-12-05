import type { InvoiceKind, InvoiceStatus, PaymentMethod } from '@buildflow/contracts';

export const INVOICE_KIND_LABELS: Record<InvoiceKind, string> = {
  advance: $localize`Előleg`,
  partial: $localize`Rész`,
  final: $localize`Vég`,
  other: $localize`Egyéb`,
};

export const INVOICE_STATUS_LABELS: Record<InvoiceStatus, string> = {
  draft: $localize`Piszkozat`,
  issued: $localize`Kiállítva`,
  cancelled: $localize`Érvénytelenítve`,
};

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  transfer: $localize`Átutalás`,
  cash: $localize`Készpénz`,
  card: $localize`Kártya`,
  other: $localize`Egyéb`,
};

/** Colour of an invoice's payment state. */
export const PAYMENT_COLORS = {
  unpaid: '#f9a825',
  partial: '#1e88e5',
  paid: '#2e7d32',
  overdue: '#c62828',
  cancelled: '#757575',
} as const;
