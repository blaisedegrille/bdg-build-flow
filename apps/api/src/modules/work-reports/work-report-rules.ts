/** Work report arithmetic (W6), pure and in decimal.js. */
import type { WorkReportStatus } from '@buildflow/contracts';
import { dec, toFixedString } from '../../common/decimal/decimal.js';

const minutes = (time: string): number => {
  const [h, m] = time.split(':').map(Number) as [number, number];
  return h * 60 + m;
};

/**
 * Hours worked between two `HH:MM` times, less the break, to two decimals; null when the
 * times do not leave positive working time.
 */
export function hoursBetween(start: string, end: string, breakMinutes: number): string | null {
  const worked = minutes(end) - minutes(start) - breakMinutes;
  if (worked <= 0) return null;
  return toFixedString(dec(worked).dividedBy(60));
}

/** Hours × rate, rounded to fillér. */
export function lineCost(hours: string, rate: string): string {
  return toFixedString(dec(hours).times(dec(rate)));
}

/** Reports that their author may still change. */
export function isEditable(status: WorkReportStatus): boolean {
  return status === 'draft' || status === 'rejected';
}
