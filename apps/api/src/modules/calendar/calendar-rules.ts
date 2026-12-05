import { CALENDAR_ITEM_KINDS, type CalendarItemKind } from '@buildflow/contracts';

type FieldError = { field: string; code: string; message: string };

export const MAX_RANGE_DAYS = 92;
const DATE = /^\d{4}-\d{2}-\d{2}$/;
const TIMESTAMP = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})$/;

const dayNumber = (date: string): number => Date.parse(`${date}T00:00:00Z`) / 86_400_000;

/** Errors for a calendar range: valid dates, in order, at most MAX_RANGE_DAYS long. */
export function rangeErrors(from: string, to: string): FieldError[] {
  if (!DATE.test(from) || Number.isNaN(dayNumber(from))) {
    return [{ field: 'from', code: 'date', message: 'Must be YYYY-MM-DD.' }];
  }
  if (!DATE.test(to) || Number.isNaN(dayNumber(to))) {
    return [{ field: 'to', code: 'date', message: 'Must be YYYY-MM-DD.' }];
  }
  const days = dayNumber(to) - dayNumber(from);
  if (days < 0) return [{ field: 'to', code: 'beforeFrom', message: 'Before from.' }];
  if (days >= MAX_RANGE_DAYS) {
    return [{ field: 'to', code: 'tooLong', message: `At most ${MAX_RANGE_DAYS} days.` }];
  }
  return [];
}

/**
 * Errors for an event's start and end: dates for an all-day event, timestamps with an
 * offset otherwise; the end not before the start.
 */
export function eventPeriodErrors(start: string, end: string, allDay: boolean): FieldError[] {
  const pattern = allDay ? DATE : TIMESTAMP;
  const message = allDay ? 'Must be YYYY-MM-DD.' : 'Must be an ISO timestamp with offset.';
  const errors: FieldError[] = [];
  if (!pattern.test(start) || Number.isNaN(Date.parse(start))) {
    errors.push({ field: 'start', code: 'format', message });
  }
  if (!pattern.test(end) || Number.isNaN(Date.parse(end))) {
    errors.push({ field: 'end', code: 'format', message });
  }
  if (errors.length === 0 && Date.parse(end) < Date.parse(start)) {
    errors.push({ field: 'end', code: 'beforeStart', message: 'Before the start.' });
  }
  return errors;
}

/** The kinds asked for (comma-separated), all of them by default; unknown ones are ignored. */
export function parseKinds(kinds: string | undefined): Set<CalendarItemKind> {
  const asked = (kinds ?? '')
    .split(',')
    .map((k) => k.trim())
    .filter((k): k is CalendarItemKind => (CALENDAR_ITEM_KINDS as readonly string[]).includes(k));
  return new Set(asked.length > 0 ? asked : CALENDAR_ITEM_KINDS);
}
