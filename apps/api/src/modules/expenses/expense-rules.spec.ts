import { describe, expect, it } from 'vitest';
import { lineAmounts, totals } from './expense-rules.js';

describe('expense rules', () => {
  it('rounds net and VAT to fillér and keeps gross = net + VAT', () => {
    expect(lineAmounts('3', '1234.5678', '27')).toEqual({
      net: '3703.70',
      vat: '1000.00',
      gross: '4703.70',
    });
    expect(lineAmounts('1.5', '999.99', '5')).toEqual({
      net: '1499.99',
      vat: '75.00',
      gross: '1574.99',
    });
  });

  it('charges no VAT at a zero rate (reverse charge, exempt)', () => {
    expect(lineAmounts('10', '2500', '0')).toEqual({
      net: '25000.00',
      vat: '0.00',
      gross: '25000.00',
    });
  });

  it('totals the lines', () => {
    expect(
      totals([
        { net: '3703.70', vat: '1000.00', gross: '4703.70' },
        { net: '25000.00', vat: '0.00', gross: '25000.00' },
      ]),
    ).toEqual({ net: '28703.70', vat: '1000.00', gross: '29703.70' });
  });
});
