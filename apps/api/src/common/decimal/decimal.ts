/**
 * Decimal arithmetic for money, quantities, rates and norms.
 *
 * Rules (docs/architecture.md, section 4.1):
 * - Never use JavaScript numbers for financial values. PostgreSQL NUMERIC arrives as a
 *   string and is converted straight to Decimal; the API sends decimals as strings.
 * - Rounding is half-up. Money is rounded to 2 places at line level; intermediate values
 *   (required quantities, hours) keep full precision.
 */
import { Decimal as DecimalJs } from 'decimal.js';

export const Decimal = DecimalJs.clone({
  precision: 40,
  rounding: DecimalJs.ROUND_HALF_UP,
  // Never switch to exponential notation in toString()/toJSON().
  toExpNeg: -40,
  toExpPos: 40,
});
export type Decimal = InstanceType<typeof Decimal>;

export const MONEY_SCALE = 2;
export const UNIT_PRICE_SCALE = 4;
export const QUANTITY_SCALE = 4;

/** Anything accepted as a decimal input. Plain numbers only if they are safe integers. */
export type DecimalInput = Decimal | string | number | bigint;

const DECIMAL_STRING = /^-?\d+(\.\d+)?$/;

/**
 * Creates a Decimal. Strings must be plain decimals ("12.50", "-3"); non-integer
 * numbers are rejected because they may already carry floating-point error.
 */
export function dec(value: DecimalInput): Decimal {
  if (Decimal.isDecimal(value)) return new Decimal(value);
  if (typeof value === 'bigint') return new Decimal(value.toString());
  if (typeof value === 'number') {
    if (!Number.isSafeInteger(value)) {
      throw new TypeError(`Refusing non-integer number ${value}: pass decimals as strings`);
    }
    return new Decimal(value);
  }
  const trimmed = value.trim();
  if (!DECIMAL_STRING.test(trimmed)) {
    throw new TypeError(`Not a decimal string: "${value}"`);
  }
  return new Decimal(trimmed);
}

/** Rounds half-up to `scale` places (default: money, 2). */
export function round(value: DecimalInput, scale = MONEY_SCALE): Decimal {
  return dec(value).toDecimalPlaces(scale, DecimalJs.ROUND_HALF_UP);
}

/** Fixed-scale string for API responses and NUMERIC columns, e.g. "1234.50". */
export function toFixedString(value: DecimalInput, scale = MONEY_SCALE): string {
  return dec(value).toFixed(scale, DecimalJs.ROUND_HALF_UP);
}

/** Sum of decimals; an empty list sums to 0. */
export function sum(values: Iterable<DecimalInput>): Decimal {
  let total = new Decimal(0);
  for (const v of values) total = total.plus(dec(v));
  return total;
}
