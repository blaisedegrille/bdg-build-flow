import { decimalToInput, formatDecimal, formatMoney, parseDecimalInput } from './decimal';

describe('decimal formatting', () => {
  it('formats without floating point', () => {
    expect(formatDecimal('1234567.5')).toBe('1\u202f234\u202f567,50');
    expect(formatDecimal('99999999999999.99')).toBe('99\u202f999\u202f999\u202f999\u202f999,99');
    expect(formatDecimal('12.5000', 0, true)).toBe('12,5');
    expect(formatDecimal(null)).toBe('');
  });

  it('shows forints without needless decimals', () => {
    expect(formatMoney('12500.00')).toBe('12\u202f500\u00a0Ft');
    expect(formatMoney('12500.50')).toBe('12\u202f500,50\u00a0Ft');
    expect(formatMoney('10.00', 'EUR')).toBe('10,00\u00a0EUR');
  });

  it('parses typed values', () => {
    expect(parseDecimalInput('1 234,5')).toBe('1234.5');
    expect(parseDecimalInput('0,25')).toBe('0.25');
    expect(parseDecimalInput('007')).toBe('7');
    expect(parseDecimalInput('1,23456')).toBeNull();
    expect(parseDecimalInput('-5')).toBeNull();
    expect(parseDecimalInput('abc')).toBeNull();
    expect(parseDecimalInput('')).toBeNull();
    expect(decimalToInput('1234.5000')).toBe('1234,5');
  });
});
