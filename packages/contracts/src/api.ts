/**
 * Shapes every BuildFlow API response follows (see docs/architecture.md, section 2.4).
 */

/** Pagination details returned with every list response. */
export interface PageMeta {
  page: number;
  pageSize: number;
  total: number;
}

/** A paginated list: `{ data, meta }`. */
export interface ListResponse<T> {
  data: T[];
  meta: PageMeta;
}

/** A single resource: `{ data }`. */
export interface ItemResponse<T> {
  data: T;
}

/** One field-level validation error inside a problem response. */
export interface FieldError {
  field: string;
  message: string;
  code?: string;
}

/** Error body, following RFC 9457 (`application/problem+json`). */
export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  instance?: string;
  traceId?: string;
  errors?: FieldError[];
}

/**
 * Money, quantities, rates and norms travel as decimal strings (e.g. "12345.50"),
 * never as JSON numbers, so no value passes through floating point.
 */
export type DecimalString = string;

export const API_PREFIX = 'api';
export const API_VERSION = '1';
