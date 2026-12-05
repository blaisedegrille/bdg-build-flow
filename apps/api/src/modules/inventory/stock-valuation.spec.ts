import { describe, expect, it } from 'vitest';
import {
  InsufficientStockError,
  averageCost,
  returnValue,
  valueIn,
  valueOut,
} from './stock-valuation.js';

const s = (v: {
  qtyAfter: unknown;
  valueAfter: unknown;
  totalCost: unknown;
  avgAfter: unknown;
}) => ({
  qty: String(v.qtyAfter),
  value: String(v.valueAfter),
  total: String(v.totalCost),
  avg: String(v.avgAfter),
});

describe('weighted average valuation', () => {
  it('averages receipts at different prices', () => {
    const a = valueIn({ qty: 0, value: 0 }, '100', { unitCost: '238' });
    expect(s(a)).toEqual({ qty: '100', value: '23800', total: '23800', avg: '238' });
    const b = valueIn({ qty: a.qtyAfter, value: a.valueAfter }, '50', { unitCost: '229' });
    expect(s(b)).toEqual({ qty: '150', value: '35250', total: '11450', avg: '235' });
  });

  it('issues at the average, rounded to fillér, and empties the value with the last unit', () => {
    const stock = { qty: '3', value: '100.00' };
    const first = valueOut(stock, '1');
    expect(s(first)).toEqual({ qty: '2', value: '66.67', total: '33.33', avg: '33.335' });
    const second = valueOut({ qty: first.qtyAfter, value: first.valueAfter }, '1');
    expect(String(second.totalCost)).toBe('33.34');
    const last = valueOut({ qty: second.qtyAfter, value: second.valueAfter }, '1');
    expect(s(last)).toMatchObject({ qty: '0', value: '0', total: '33.33' });
  });

  it('refuses to issue more than is on hand', () => {
    expect(() => valueOut({ qty: '2', value: '10' }, '2.5')).toThrow(InsufficientStockError);
  });

  it('can carry an exact value in (transfers)', () => {
    const t = valueIn({ qty: '1', value: '10' }, '2', { totalCost: '66.67' });
    expect(s(t)).toEqual({ qty: '3', value: '76.67', total: '66.67', avg: '25.5567' });
    expect(String(t.unitCost)).toBe('33.335');
  });

  it('values a return at the project net issue cost', () => {
    expect(String(returnValue({ qty: '3', cost: '100' }, '1').totalCost)).toBe('33.33');
    expect(String(returnValue({ qty: '3', cost: '100' }, '3').totalCost)).toBe('100');
    expect(() => returnValue({ qty: '3', cost: '100' }, '4')).toThrow(InsufficientStockError);
  });

  it('has no average for an empty shelf', () => {
    expect(String(averageCost(0, 0))).toBe('0');
  });
});
