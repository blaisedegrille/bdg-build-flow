/** Collects positional parameters while a raw SQL statement is assembled. */
export class SqlParams {
  readonly values: unknown[] = [];

  /** Adds a value and returns its placeholder, e.g. `$3`. */
  add(value: unknown): string {
    this.values.push(value);
    return `$${this.values.length}`;
  }
}

/** `%term%` for LIKE, with the user's `%`, `_` and `\` matched literally. */
export function containsPattern(term: string): string {
  return `%${term.trim().replace(/[\\%_]/g, '\\$&')}%`;
}

/**
 * Accent- and case-insensitive "contains" on an expression, using the trigram indexes
 * built on `immutable_unaccent(lower(column))`.
 */
export function searchCondition(expression: string, term: string, params: SqlParams): string {
  return `immutable_unaccent(lower(${expression})) LIKE immutable_unaccent(lower(${params.add(containsPattern(term))}))`;
}

/** Trims strings and turns blank ones into null; leaves other values (and undefined) alone. */
export function clean<T>(value: T): T | null {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return (trimmed === '' ? null : trimmed) as T | null;
}
