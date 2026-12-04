import { HttpException, HttpStatus } from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { PROBLEM_TYPES, type ProblemDetails } from '@buildflow/contracts';
import { EntityNotFoundError, OptimisticLockVersionMismatchError, QueryFailedError } from 'typeorm';
import { ProblemException } from './problem.exception.js';

/** Problem body without the per-request fields (`instance`, `traceId`). */
export type ProblemBody = Omit<ProblemDetails, 'instance' | 'traceId'>;

const STATUS_TITLES: Record<number, string> = {
  400: 'Bad Request',
  401: 'Unauthorized',
  403: 'Forbidden',
  404: 'Not Found',
  405: 'Method Not Allowed',
  406: 'Not Acceptable',
  409: 'Conflict',
  410: 'Gone',
  413: 'Payload Too Large',
  415: 'Unsupported Media Type',
  422: 'Unprocessable Content',
  429: 'Too Many Requests',
  500: 'Internal Server Error',
  502: 'Bad Gateway',
  503: 'Service Unavailable',
};

const titleFor = (status: number): string => STATUS_TITLES[status] ?? 'Error';

/** PostgreSQL SQLSTATE codes we translate; everything else is a 500. */
const PG = {
  uniqueViolation: '23505',
  foreignKeyViolation: '23503',
  serializationFailure: '40001',
  deadlockDetected: '40P01',
} as const;

function pgCode(error: QueryFailedError): string | undefined {
  const driverError = (error as { driverError?: { code?: unknown } }).driverError;
  return typeof driverError?.code === 'string' ? driverError.code : undefined;
}

function httpDetail(exception: HttpException): string | undefined {
  const response = exception.getResponse();
  if (typeof response === 'string') return response;
  const message = (response as { message?: unknown }).message;
  if (typeof message === 'string') return message;
  if (Array.isArray(message)) return message.filter((m) => typeof m === 'string').join('; ');
  return undefined;
}

/**
 * Maps any thrown value to a problem body. Unknown errors become a generic 500:
 * messages, SQL and stack traces never reach the client (they are logged instead).
 */
export function toProblem(exception: unknown): ProblemBody {
  if (exception instanceof ProblemException) {
    const status = exception.getStatus();
    return {
      type: exception.problemType,
      title: exception.title ?? titleFor(status),
      status,
      ...(exception.detail !== undefined ? { detail: exception.detail } : {}),
      ...(exception.errors !== undefined ? { errors: exception.errors } : {}),
    };
  }

  if (exception instanceof ThrottlerException) {
    return {
      type: PROBLEM_TYPES.rateLimited,
      title: titleFor(HttpStatus.TOO_MANY_REQUESTS),
      status: HttpStatus.TOO_MANY_REQUESTS,
      detail: 'Too many requests. Please wait a moment and try again.',
    };
  }

  if (exception instanceof HttpException) {
    const status = exception.getStatus();
    const detail = status < 500 ? httpDetail(exception) : undefined;
    return {
      type: 'about:blank',
      title: titleFor(status),
      status,
      ...(detail ? { detail } : {}),
    };
  }

  if (exception instanceof OptimisticLockVersionMismatchError) {
    return {
      type: PROBLEM_TYPES.staleVersion,
      title: 'Stale version',
      status: HttpStatus.CONFLICT,
      detail: 'The record was changed by someone else. Reload it and try again.',
    };
  }

  if (exception instanceof EntityNotFoundError) {
    return { type: 'about:blank', title: titleFor(404), status: HttpStatus.NOT_FOUND };
  }

  if (exception instanceof QueryFailedError) {
    switch (pgCode(exception)) {
      case PG.uniqueViolation:
        return {
          type: PROBLEM_TYPES.conflict,
          title: titleFor(409),
          status: HttpStatus.CONFLICT,
          detail: 'A record with the same values already exists.',
        };
      case PG.foreignKeyViolation:
        return {
          type: PROBLEM_TYPES.conflict,
          title: titleFor(409),
          status: HttpStatus.CONFLICT,
          detail: 'The record is referenced by other data, or refers to data that does not exist.',
        };
      case PG.serializationFailure:
      case PG.deadlockDetected:
        return {
          type: PROBLEM_TYPES.conflict,
          title: titleFor(409),
          status: HttpStatus.CONFLICT,
          detail: 'The operation clashed with a concurrent change. Please try again.',
        };
      default:
        break;
    }
  }

  return {
    type: 'about:blank',
    title: titleFor(500),
    status: HttpStatus.INTERNAL_SERVER_ERROR,
  };
}
