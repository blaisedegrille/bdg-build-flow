import { Type } from 'class-transformer';
import { IsEmail, IsInt, Min, ValidateNested } from 'class-validator';
import { PROBLEM_TYPES } from '@buildflow/contracts';
import { ValidationProblem } from '../errors/problem.exception.js';
import { toProblem } from '../errors/to-problem.js';
import { createValidationPipe } from './validation.js';

class ItemDto {
  @IsInt()
  @Min(1)
  quantity!: number;
}

class OrderDto {
  @IsEmail()
  email!: string;

  @ValidateNested({ each: true })
  @Type(() => ItemDto)
  items!: ItemDto[];
}

async function run(body: unknown): Promise<unknown> {
  return createValidationPipe().transform(body, { type: 'body', metatype: OrderDto });
}

async function fieldErrors(body: unknown) {
  const error = await run(body).catch((e: unknown) => e);
  expect(error).toBeInstanceOf(ValidationProblem);
  return toProblem(error);
}

describe('createValidationPipe', () => {
  it('returns a DTO instance for valid input', async () => {
    await expect(run({ email: 'a@b.hu', items: [{ quantity: 2 }] })).resolves.toBeInstanceOf(
      OrderDto,
    );
  });

  it('reports nested errors with dotted paths and constraint codes', async () => {
    const problem = await fieldErrors({ email: 'nope', items: [{ quantity: 1 }, { quantity: 0 }] });
    expect(problem.type).toBe(PROBLEM_TYPES.validation);
    expect(problem.status).toBe(400);
    expect(problem.errors).toEqual([
      { field: 'email', code: 'isEmail', message: 'email must be an email' },
      { field: 'items.1.quantity', code: 'min', message: 'quantity must not be less than 1' },
    ]);
  });

  it('rejects unknown properties instead of dropping them', async () => {
    const problem = await fieldErrors({ email: 'a@b.hu', items: [], isAdmin: true });
    expect(problem.errors).toEqual([
      expect.objectContaining({ field: 'isAdmin', code: 'whitelistValidation' }),
    ]);
  });

  it('does not convert strings to numbers implicitly', async () => {
    const problem = await fieldErrors({ email: 'a@b.hu', items: [{ quantity: '2' }] });
    expect(problem.errors?.map((e) => e.field)).toContain('items.0.quantity');
  });
});
