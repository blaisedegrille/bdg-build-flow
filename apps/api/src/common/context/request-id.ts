import { randomUUID } from 'node:crypto';
import type { IncomingMessage } from 'node:http';

/** Accepted incoming request IDs: nginx's 32 hex chars, UUIDs and similar. Anything else is replaced. */
const ACCEPTED_REQUEST_ID = /^[A-Za-z0-9._-]{8,128}$/;

type RequestWithId = IncomingMessage & { id?: unknown };

/**
 * Returns the request's ID, assigning one on first use. An incoming `X-Request-Id`
 * (set by nginx) is kept when it looks safe, so one ID links the nginx log, the API log
 * and the `traceId` of an error response. Both the logger and the request context call
 * this, so whichever runs first decides and the other reuses it.
 */
export function resolveRequestId(req: IncomingMessage): string {
  const request = req as RequestWithId;
  if (typeof request.id === 'string' && request.id !== '') return request.id;
  const header = req.headers['x-request-id'];
  const incoming = Array.isArray(header) ? header[0] : header;
  const id = incoming !== undefined && ACCEPTED_REQUEST_ID.test(incoming) ? incoming : randomUUID();
  request.id = id;
  return id;
}

/** Key of the client IP in the request context (nestjs-cls). */
export const CLS_CLIENT_IP = 'client.ip';
