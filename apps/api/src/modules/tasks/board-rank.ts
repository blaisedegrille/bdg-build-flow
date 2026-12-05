/**
 * Board order: tasks sort by `board_rank`, a string over 'a'..'z' compared bytewise
 * (the column is `COLLATE "C"`). Moving a task gives it a rank strictly between its new
 * neighbours. Generated ranks never end in 'a', so there is always room below them.
 */

const END = 96; // below 'a': the lower bound has run out
const TOP = 123; // above 'z': no upper bound
const A = 97;
const B = 98;

/** A rank strictly between `before` and `after` (null: no bound). */
export function rankBetween(before: string | null, after: string | null): string {
  if (before !== null && after !== null && before >= after) {
    throw new RangeError(`No rank between ${before} and ${after}.`);
  }
  const low = before ?? '';
  let bounded = after !== null;
  let out = '';
  for (let i = 0; ; i++) {
    const lo = i < low.length ? low.charCodeAt(i) : END;
    const hi = bounded && i < after!.length ? after!.charCodeAt(i) : TOP;
    if (lo === hi) {
      out += String.fromCharCode(lo);
      continue;
    }
    const mid = (lo + hi) >> 1;
    if (mid > lo && mid < hi && mid >= B) return out + String.fromCharCode(mid);
    // No room at this position: copy the lower character (or 'a') and look further.
    const c = lo === END ? A : lo;
    out += String.fromCharCode(c);
    bounded = bounded && c === hi;
  }
}

/** `count` evenly spaced ranks of equal length, in order; for renumbering a column. */
export function spreadRanks(count: number): string[] {
  const digits = 25; // 'b'..'z'
  let width = 1;
  while (digits ** width < (count + 1) * 4) width++;
  const step = Math.floor(digits ** width / (count + 1));
  return Array.from({ length: count }, (_, i) => {
    let n = step * (i + 1);
    let s = '';
    for (let w = 0; w < width; w++) {
      s = String.fromCharCode(B + (n % digits)) + s;
      n = Math.floor(n / digits);
    }
    return s;
  });
}
