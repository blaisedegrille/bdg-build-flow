import { validate } from 'class-validator';
import { Decimal, dec, round, sum, toFixedString } from './decimal.js';
import { decimalTransformer } from './decimal.transformer.js';
import { DECIMAL_LIMITS, IsDecimalString } from './is-decimal-string.js';

describe('decimal helpers', () => {
  it('avoids floating-point error', () => {
    expect(dec('0.1').plus('0.2').toString()).toBe('0.3');
    expect(sum(['19.99', '0.01', '1000000000000.10']).toString()).toBe('1000000000020.1');
  });

  it('rounds half-up, including negative values away from zero', () => {
    expect(round('2.345').toString()).toBe('2.35');
    expect(round('2.344').toString()).toBe('2.34');
    expect(round('-2.345').toString()).toBe('-2.35');
    expect(round('1.00005', 4).toString()).toBe('1.0001');
  });

  it('formats fixed-scale strings without exponents', () => {
    expect(toFixedString('1234.5')).toBe('1234.50');
    expect(toFixedString('0.0000001', 4)).toBe('0.0000');
    expect(dec('0.00000001').toString()).toBe('0.00000001');
    expect(dec('123456789012345678901234567890').toString()).toBe('123456789012345678901234567890');
  });

  it('computes a VAT line the way the spec describes (27% on 1 234.57)', () => {
    const net = round(dec('3.5').times('352.735'));
    const vat = round(net.times('27').dividedBy(100));
    expect([net, vat, net.plus(vat)].map((d) => toFixedString(d))).toEqual([
      '1234.57',
      '333.33',
      '1567.90',
    ]);
  });

  it('rejects floats and malformed strings', () => {
    expect(() => dec(0.1)).toThrow(/non-integer/);
    expect(() => dec('1e5')).toThrow(/Not a decimal/);
    expect(() => dec('12,50')).toThrow(/Not a decimal/);
    expect(() => dec('')).toThrow(/Not a decimal/);
    expect(dec(42).toString()).toBe('42');
    expect(dec(10n ** 20n).toString()).toBe('100000000000000000000');
  });
});

describe('decimalTransformer', () => {
  it('round-trips NUMERIC strings exactly', () => {
    const fromDb = decimalTransformer.from('1234.5600') as Decimal;
    expect(fromDb).toBeInstanceOf(Decimal);
    expect(decimalTransformer.to(fromDb)).toBe('1234.56');
    expect(decimalTransformer.from(null)).toBeNull();
    expect(decimalTransformer.to(null)).toBeNull();
    expect(decimalTransformer.to('7.10')).toBe('7.1');
  });
});

describe('IsDecimalString', () => {
  class LineDto {
    @IsDecimalString(DECIMAL_LIMITS.quantity)
    quantity!: unknown;

    @IsDecimalString({ ...DECIMAL_LIMITS.money, allowNegative: true })
    adjustment!: unknown;
  }

  const check = async (quantity: unknown, adjustment: unknown = '0') =>
    (await validate(Object.assign(new LineDto(), { quantity, adjustment }))).map((e) => e.property);

  it('accepts decimal strings within precision', async () => {
    expect(await check('12.5', '-3.25')).toEqual([]);
    expect(await check('12345678901.1234')).toEqual([]);
  });

  it.each([12.5, '12.12345', '-1', '1e3', '123456789012', '', ' 1', null])(
    'rejects %j',
    async (value) => {
      expect(await check(value)).toEqual(['quantity']);
    },
  );
});
