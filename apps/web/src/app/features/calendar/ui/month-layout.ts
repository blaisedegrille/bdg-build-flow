/** Calendar arithmetic on `YYYY-MM-DD` strings (no time zones involved). */

const DAY = 86_400_000;
const toUtc = (date: string): number => Date.parse(`${date}T00:00:00Z`);
const fromUtc = (ms: number): string => new Date(ms).toISOString().slice(0, 10);

export function addDays(date: string, days: number): string {
  return fromUtc(toUtc(date) + days * DAY);
}

export function daysBetween(from: string, to: string): number {
  return Math.round((toUtc(to) - toUtc(from)) / DAY);
}

/** Monday of the week containing `date`. */
export function weekStart(date: string): string {
  const weekday = (new Date(toUtc(date)).getUTCDay() + 6) % 7;
  return addDays(date, -weekday);
}

/** `YYYY-MM` moved by `months`. */
export function addMonths(month: string, months: number): string {
  const [y, m] = month.split('-').map(Number) as [number, number];
  const d = new Date(Date.UTC(y, m - 1 + months, 1));
  return d.toISOString().slice(0, 7);
}

/** The weeks (Monday first) that show the month, as lists of seven dates. */
export function monthWeeks(month: string): string[][] {
  const first = `${month}-01`;
  const last = addDays(`${addMonths(month, 1)}-01`, -1);
  const weeks: string[][] = [];
  for (let start = weekStart(first); start <= last; start = addDays(start, 7)) {
    weeks.push(Array.from({ length: 7 }, (_, i) => addDays(start, i)));
  }
  return weeks;
}

export interface Segment<T> {
  item: T;
  /** 1-based grid column of the first day shown. */
  col: number;
  span: number;
  /** 0-based row under the day numbers. */
  lane: number;
  continuesBefore: boolean;
  continuesAfter: boolean;
}

/**
 * Places items (inclusive date ranges) on one week: clipped to the week, longer ones first,
 * each in the first lane free across all its days.
 */
export function layoutWeek<T>(
  days: string[],
  items: T[],
  range: (item: T) => { start: string; end: string },
): { segments: Segment<T>[]; lanes: number } {
  const first = days[0]!;
  const last = days[days.length - 1]!;
  const placed = items
    .map((item) => ({ item, ...range(item) }))
    .filter((r) => r.start <= last && r.end >= first)
    .map((r) => {
      const start = r.start < first ? first : r.start;
      const end = r.end > last ? last : r.end;
      return {
        item: r.item,
        col: daysBetween(first, start) + 1,
        span: daysBetween(start, end) + 1,
        continuesBefore: r.start < first,
        continuesAfter: r.end > last,
      };
    })
    .sort((a, b) => a.col - b.col || b.span - a.span);
  const laneEnds: number[] = [];
  const segments = placed.map((s) => {
    let lane = laneEnds.findIndex((end) => end < s.col);
    if (lane < 0) lane = laneEnds.length;
    laneEnds[lane] = s.col + s.span - 1;
    return { ...s, lane };
  });
  return { segments, lanes: laneEnds.length };
}
