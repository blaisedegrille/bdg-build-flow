import type { ValueTransformer } from 'typeorm';
import { Decimal, dec } from './decimal.js';

/**
 * TypeORM transformer for NUMERIC columns: Decimal in the entity, exact string in SQL.
 * Use on every NUMERIC column: `@Column({ type: 'numeric', precision: 15, scale: 2,
 * transformer: decimalTransformer })`.
 */
export const decimalTransformer: ValueTransformer = {
  to(value: Decimal | string | null | undefined): string | null | undefined {
    if (value === null || value === undefined) return value;
    return dec(value).toFixed();
  },
  from(value: string | null): Decimal | null {
    return value === null ? null : new Decimal(value);
  },
};
