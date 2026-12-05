import { FormControl } from '@angular/forms';
import { decimalValidator } from './decimal-validator';

describe('decimalValidator', () => {
  const check = (value: string, ...args: Parameters<typeof decimalValidator>) =>
    decimalValidator(...args)(new FormControl(value, { nonNullable: true }));

  it('accepts comma or point decimals within the scale', () => {
    expect(check('12,5', 4)).toBeNull();
    expect(check('1 250', 4)).toBeNull();
    expect(check('', 4)).toBeNull();
    expect(check('1,23456', 4)).toEqual({ decimal: true });
    expect(check('-3', 4)).toEqual({ decimal: true });
  });

  it('refuses zero quantities and percentages over 100', () => {
    expect(check('0', 4, { positive: true })).toEqual({ positive: true });
    expect(check('0,0', 4, { positive: true })).toEqual({ positive: true });
    expect(check('0,5', 4, { positive: true })).toBeNull();
    expect(check('100', 4, { max100: true })).toBeNull();
    expect(check('99,99', 4, { max100: true })).toBeNull();
    expect(check('100,5', 4, { max100: true })).toEqual({ max100: true });
  });
});
