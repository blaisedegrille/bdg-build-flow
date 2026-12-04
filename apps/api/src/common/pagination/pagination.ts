import type { ListResponse } from '@buildflow/contracts';
import { ValidationProblem } from '../errors/problem.exception.js';
import type { PageQueryDto } from './page-query.dto.js';

export interface SortTerm {
  /** Column or query-builder expression, from the endpoint's allow-list. */
  column: string;
  direction: 'ASC' | 'DESC';
}

/**
 * Parses `sort` against an allow-list mapping API field names to columns, so clients
 * can never sort by (or inject) arbitrary SQL. Falls back to `fallback` when absent.
 */
export function parseSort(
  sort: string | undefined,
  allowed: Readonly<Record<string, string>>,
  fallback: SortTerm[],
): SortTerm[] {
  if (!sort) return fallback;
  const terms: SortTerm[] = [];
  const unknown: string[] = [];
  for (const raw of sort.split(',')) {
    const descending = raw.startsWith('-');
    const field = descending ? raw.slice(1) : raw;
    const column = Object.hasOwn(allowed, field) ? allowed[field] : undefined;
    if (column === undefined) unknown.push(field);
    else terms.push({ column, direction: descending ? 'DESC' : 'ASC' });
  }
  if (unknown.length > 0) {
    throw new ValidationProblem([
      {
        field: 'sort',
        code: 'sortField',
        message: `Cannot sort by ${unknown.join(', ')}. Allowed: ${Object.keys(allowed).join(', ')}`,
      },
    ]);
  }
  return terms;
}

export function pageOffset(query: Pick<PageQueryDto, 'page' | 'pageSize'>): number {
  return (query.page - 1) * query.pageSize;
}

export function toListResponse<T>(
  data: T[],
  total: number,
  query: Pick<PageQueryDto, 'page' | 'pageSize'>,
): ListResponse<T> {
  return { data, meta: { page: query.page, pageSize: query.pageSize, total } };
}
