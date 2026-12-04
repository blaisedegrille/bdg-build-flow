import type { ParamMap, Params } from '@angular/router';
import { HttpParams } from '@angular/common/http';

/**
 * List state lives in the URL (`?page=2&sort=-createdAt&search=kovacs`), so lists survive
 * reloads, can be shared as links and work with the back button.
 */
export interface ListQuery {
  page: number;
  pageSize: number;
  sort?: string;
  /** Feature-specific filters, e.g. `{ search: 'kovács', active: 'true' }`. */
  filters: Record<string, string>;
}

export const PAGE_SIZES = [10, 25, 50, 100];

export function readListQuery(params: ParamMap, filterKeys: readonly string[] = []): ListQuery {
  const int = (key: string, fallback: number, max = Number.MAX_SAFE_INTEGER): number => {
    const value = Number(params.get(key));
    return Number.isInteger(value) && value >= 1 ? Math.min(value, max) : fallback;
  };
  const filters: Record<string, string> = {};
  for (const key of filterKeys) {
    const value = params.get(key);
    if (value) filters[key] = value;
  }
  const sort = params.get('sort') ?? undefined;
  return {
    page: int('page', 1),
    pageSize: int('pageSize', 25, 100),
    ...(sort ? { sort } : {}),
    filters,
  };
}

/** Query parameters for the router: defaults are left out to keep URLs short. */
export function listQueryParams(query: ListQuery): Params {
  return {
    page: query.page > 1 ? query.page : null,
    pageSize: query.pageSize !== 25 ? query.pageSize : null,
    sort: query.sort ?? null,
    ...Object.fromEntries(Object.entries(query.filters).map(([k, v]) => [k, v || null])),
  };
}

export function toHttpParams(query: ListQuery): HttpParams {
  let params = new HttpParams().set('page', query.page).set('pageSize', query.pageSize);
  if (query.sort) params = params.set('sort', query.sort);
  for (const [key, value] of Object.entries(query.filters)) {
    if (value) params = params.set(key, value);
  }
  return params;
}

/** Converts a mat-sort state to the API's `sort` parameter. */
export function sortParam(active: string, direction: 'asc' | 'desc' | ''): string | undefined {
  return direction === '' ? undefined : direction === 'desc' ? `-${active}` : active;
}

/** Converts the API's `sort` parameter back to mat-sort state. */
export function sortState(sort: string | undefined): {
  active: string;
  direction: 'asc' | 'desc' | '';
} {
  if (!sort) return { active: '', direction: '' };
  const first = sort.split(',')[0] ?? '';
  return first.startsWith('-')
    ? { active: first.slice(1), direction: 'desc' }
    : { active: first, direction: 'asc' };
}
