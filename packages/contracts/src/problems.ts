/**
 * `type` values of RFC 9457 problem responses that clients may act on.
 * Generic HTTP errors use "about:blank" with the status code deciding.
 */
export const PROBLEM_TYPES = {
  /** Request body, query or path failed validation; see `errors[]`. */
  validation: 'urn:buildflow:problem:validation',
  /** The change conflicts with existing data (duplicate value, record still in use). */
  conflict: 'urn:buildflow:problem:conflict',
  /** The record changed since it was loaded (optimistic locking); reload and retry. */
  staleVersion: 'urn:buildflow:problem:stale-version',
  /** A business rule rejected the operation (e.g. editing a sent quotation). */
  businessRule: 'urn:buildflow:problem:business-rule',
  /** Too many requests; retry later. */
  rateLimited: 'urn:buildflow:problem:rate-limited',
} as const;

export type ProblemType = (typeof PROBLEM_TYPES)[keyof typeof PROBLEM_TYPES] | 'about:blank';

/** Header carrying the request ID end to end (nginx → API → logs → problem `traceId`). */
export const REQUEST_ID_HEADER = 'X-Request-Id';
