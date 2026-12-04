import { ValidationProblem } from '../errors/problem.exception.js';
import { createValidationPipe } from '../validation/validation.js';
import { PageQueryDto } from './page-query.dto.js';
import { pageOffset, parseSort, toListResponse } from './pagination.js';

const allowed = { name: 'c.name', createdAt: 'c.created_at' };
const fallback = [{ column: 'c.name', direction: 'ASC' as const }];

describe('parseSort', () => {
  it('maps API fields to columns with direction', () => {
    expect(parseSort('-createdAt,name', allowed, fallback)).toEqual([
      { column: 'c.created_at', direction: 'DESC' },
      { column: 'c.name', direction: 'ASC' },
    ]);
  });

  it('uses the fallback when sort is absent', () => {
    expect(parseSort(undefined, allowed, fallback)).toBe(fallback);
  });

  it('rejects fields outside the allow-list, including prototype keys', () => {
    expect(() => parseSort('passwordHash', allowed, fallback)).toThrow(ValidationProblem);
    expect(() => parseSort('constructor', allowed, fallback)).toThrow(ValidationProblem);
  });
});

describe('PageQueryDto', () => {
  const parse = (query: Record<string, string | undefined>) =>
    createValidationPipe().transform(query, { type: 'query', metatype: PageQueryDto });

  it('applies defaults', async () => {
    await expect(parse({})).resolves.toMatchObject({ page: 1, pageSize: 25 });
  });

  it('converts query strings to integers', async () => {
    const q = (await parse({ page: '3', pageSize: '50', sort: '-createdAt' })) as PageQueryDto;
    expect(q).toMatchObject({ page: 3, pageSize: 50, sort: '-createdAt' });
    expect(pageOffset(q)).toBe(100);
    expect(toListResponse(['a'], 101, q)).toEqual({
      data: ['a'],
      meta: { page: 3, pageSize: 50, total: 101 },
    });
  });

  it.each([{ page: '0' }, { pageSize: '101' }, { page: 'x' }, { sort: 'name;drop' }])(
    'rejects %j',
    async (query) => {
      await expect(parse(query)).rejects.toBeInstanceOf(ValidationProblem);
    },
  );
});
