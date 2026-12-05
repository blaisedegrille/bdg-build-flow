import type { InvoiceSummary } from '@buildflow/contracts';
import { PAYMENT_COLORS } from './invoice-labels';

const PAYMENT_NAMES = {
  unpaid: $localize`Fizetetlen`,
  partial: $localize`Részben fizetve`,
  paid: $localize`Fizetve`,
  overdue: $localize`Lejárt`,
  cancelled: $localize`Érvénytelenítve`,
} as const;

/** One chip for an invoice: cancelled, overdue, or its payment status. */
export function invoiceState(i: InvoiceSummary): { name: string; color: string } {
  const key = i.status === 'cancelled' ? 'cancelled' : i.overdue ? 'overdue' : i.paymentStatus;
  return { name: PAYMENT_NAMES[key], color: PAYMENT_COLORS[key] };
}
