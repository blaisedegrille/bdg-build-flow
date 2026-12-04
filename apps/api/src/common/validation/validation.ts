import { ValidationPipe, type ValidationError } from '@nestjs/common';
import type { FieldError } from '@buildflow/contracts';
import { ValidationProblem } from '../errors/problem.exception.js';

/**
 * Flattens class-validator's error tree into field errors with dotted paths,
 * e.g. `items.0.quantity`. One entry per failed constraint; `code` is the
 * constraint name (isEmail, min, ...) so the web app can translate it.
 */
export function flattenValidationErrors(errors: ValidationError[], parentPath = ''): FieldError[] {
  return errors.flatMap((error) => {
    const field = parentPath ? `${parentPath}.${error.property}` : error.property;
    const own = Object.entries(error.constraints ?? {}).map(([code, message]) => ({
      field,
      message,
      code,
    }));
    return [...own, ...flattenValidationErrors(error.children ?? [], field)];
  });
}

/**
 * Global validation: unknown properties are rejected (not silently dropped), and
 * payloads are transformed into DTO instances. Conversions are explicit (`@Type`),
 * so "12" never becomes 12 by accident.
 */
export function createValidationPipe(): ValidationPipe {
  return new ValidationPipe({
    whitelist: true,
    forbidNonWhitelisted: true,
    transform: true,
    transformOptions: { enableImplicitConversion: false },
    validationError: { target: false, value: false },
    stopAtFirstError: false,
    exceptionFactory: (errors) => new ValidationProblem(flattenValidationErrors(errors)),
  });
}
