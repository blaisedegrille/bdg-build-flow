import {
  BadRequestException,
  ForbiddenException,
  InternalServerErrorException,
  NotFoundException,
} from '@nestjs/common';
import { ThrottlerException } from '@nestjs/throttler';
import { PROBLEM_TYPES } from '@buildflow/contracts';
import { EntityNotFoundError, OptimisticLockVersionMismatchError, QueryFailedError } from 'typeorm';
import {
  BusinessRuleProblem,
  ConflictProblem,
  StaleVersionProblem,
  ValidationProblem,
} from './problem.exception.js';
import { toProblem } from './to-problem.js';

function queryFailed(code: string): QueryFailedError {
  const driverError = Object.assign(new Error('duplicate key value violates "uq_users_email"'), {
    code,
  });
  return new QueryFailedError('INSERT INTO users ...', [], driverError);
}

describe('toProblem', () => {
  it('passes our problem exceptions through unchanged', () => {
    const errors = [{ field: 'email', message: 'email must be an email', code: 'isEmail' }];
    expect(toProblem(new ValidationProblem(errors))).toEqual({
      type: PROBLEM_TYPES.validation,
      title: 'Validation failed',
      status: 400,
      detail: 'One or more fields are invalid.',
      errors,
    });
    expect(toProblem(new BusinessRuleProblem('A sent quotation cannot be edited.'))).toMatchObject({
      type: PROBLEM_TYPES.businessRule,
      status: 422,
      detail: 'A sent quotation cannot be edited.',
    });
    expect(toProblem(new ConflictProblem('Email already in use.'))).toMatchObject({
      type: PROBLEM_TYPES.conflict,
      status: 409,
    });
    expect(toProblem(new StaleVersionProblem())).toMatchObject({
      type: PROBLEM_TYPES.staleVersion,
      status: 409,
    });
  });

  it('maps Nest HTTP exceptions to about:blank with their message', () => {
    expect(toProblem(new NotFoundException('Project not found'))).toEqual({
      type: 'about:blank',
      title: 'Not Found',
      status: 404,
      detail: 'Project not found',
    });
    expect(toProblem(new ForbiddenException())).toMatchObject({ status: 403, title: 'Forbidden' });
    expect(toProblem(new BadRequestException(['a is bad', 'b is bad']))).toMatchObject({
      status: 400,
      detail: 'a is bad; b is bad',
    });
  });

  it('never exposes the message of a 5xx HTTP exception', () => {
    const problem = toProblem(new InternalServerErrorException('db password is hunter2'));
    expect(problem).toEqual({ type: 'about:blank', title: 'Internal Server Error', status: 500 });
  });

  it('maps rate limiting to 429', () => {
    expect(toProblem(new ThrottlerException())).toMatchObject({
      type: PROBLEM_TYPES.rateLimited,
      status: 429,
    });
  });

  it('maps PostgreSQL constraint violations without leaking SQL', () => {
    const unique = toProblem(queryFailed('23505'));
    expect(unique).toMatchObject({ type: PROBLEM_TYPES.conflict, status: 409 });
    expect(JSON.stringify(unique)).not.toMatch(/uq_users_email|INSERT/);

    expect(toProblem(queryFailed('23503'))).toMatchObject({ status: 409 });
    expect(toProblem(queryFailed('40P01'))).toMatchObject({ status: 409 });
  });

  it('turns other database errors into a generic 500', () => {
    expect(toProblem(queryFailed('42P01'))).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
    });
  });

  it('maps TypeORM lookup and locking errors', () => {
    expect(toProblem(new EntityNotFoundError('Project', { id: 'x' }))).toMatchObject({
      status: 404,
    });
    expect(toProblem(new OptimisticLockVersionMismatchError('Project', 2, 3))).toMatchObject({
      type: PROBLEM_TYPES.staleVersion,
      status: 409,
    });
  });

  it('hides unknown errors completely', () => {
    expect(toProblem(new TypeError("Cannot read properties of undefined (reading 'id')"))).toEqual({
      type: 'about:blank',
      title: 'Internal Server Error',
      status: 500,
    });
    expect(toProblem('a thrown string')).toMatchObject({ status: 500 });
  });
});
