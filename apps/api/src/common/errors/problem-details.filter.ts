import {
  type ArgumentsHost,
  Catch,
  type ExceptionFilter,
  HttpStatus,
  Logger,
} from '@nestjs/common';
import type { ProblemDetails } from '@buildflow/contracts';
import type { Request, Response } from 'express';
import { resolveRequestId } from '../context/request-id.js';
import { toProblem } from './to-problem.js';

/**
 * Turns every error into an `application/problem+json` response (RFC 9457) carrying the
 * request ID as `traceId`. Server errors are logged with their stack; the client only
 * sees a generic message.
 */
@Catch()
export class ProblemDetailsFilter implements ExceptionFilter {
  private readonly logger = new Logger('ProblemDetails');

  catch(exception: unknown, host: ArgumentsHost): void {
    if (host.getType() !== 'http') {
      this.logger.error(exception);
      return;
    }

    const http = host.switchToHttp();
    const req = http.getRequest<Request>();
    const res = http.getResponse<Response>();
    const traceId = resolveRequestId(req);
    const problem: ProblemDetails = {
      ...toProblem(exception),
      instance: req.originalUrl.split('?')[0] ?? req.originalUrl,
      traceId,
    };

    if (problem.status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(
        { err: exception, traceId, method: req.method, url: req.originalUrl },
        'Request failed',
      );
    }

    if (res.headersSent) return;
    res.status(problem.status).type('application/problem+json').json(problem);
  }
}
