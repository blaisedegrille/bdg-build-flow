import { HttpException, HttpStatus } from '@nestjs/common';
import { type FieldError, PROBLEM_TYPES, type ProblemType } from '@buildflow/contracts';

export interface ProblemInit {
  status: number;
  type?: ProblemType;
  title?: string;
  detail?: string;
  errors?: FieldError[];
}

/**
 * An error that becomes an RFC 9457 problem response as-is.
 * Throw subclasses from services; never put internal details in `detail`.
 */
export class ProblemException extends HttpException {
  readonly problemType: ProblemType;
  readonly title: string | undefined;
  readonly detail: string | undefined;
  readonly errors: FieldError[] | undefined;

  constructor(init: ProblemInit) {
    super(init.detail ?? init.title ?? 'Error', init.status);
    this.problemType = init.type ?? 'about:blank';
    this.title = init.title;
    this.detail = init.detail;
    this.errors = init.errors;
  }
}

/** 400: input failed validation. */
export class ValidationProblem extends ProblemException {
  constructor(errors: FieldError[], detail = 'One or more fields are invalid.') {
    super({
      status: HttpStatus.BAD_REQUEST,
      type: PROBLEM_TYPES.validation,
      title: 'Validation failed',
      detail,
      errors,
    });
  }
}

/** 422: a business rule rejected the operation, e.g. "A sent quotation cannot be edited." */
export class BusinessRuleProblem extends ProblemException {
  constructor(detail: string, errors?: FieldError[]) {
    super({
      status: HttpStatus.UNPROCESSABLE_ENTITY,
      type: PROBLEM_TYPES.businessRule,
      title: 'Business rule violated',
      detail,
      ...(errors ? { errors } : {}),
    });
  }
}

/** 409: conflicts with existing data. */
export class ConflictProblem extends ProblemException {
  constructor(detail: string, errors?: FieldError[]) {
    super({
      status: HttpStatus.CONFLICT,
      type: PROBLEM_TYPES.conflict,
      title: 'Conflict',
      detail,
      ...(errors ? { errors } : {}),
    });
  }
}

/** 409: the record changed since the client loaded it. */
export class StaleVersionProblem extends ProblemException {
  constructor(detail = 'The record was changed by someone else. Reload it and try again.') {
    super({
      status: HttpStatus.CONFLICT,
      type: PROBLEM_TYPES.staleVersion,
      title: 'Stale version',
      detail,
    });
  }
}
