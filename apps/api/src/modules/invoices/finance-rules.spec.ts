import { describe, expect, it } from 'vitest';
import { outstandingOf, paymentStatusOf, profitability } from './finance-rules.js';

describe('finance rules', () => {
  it('derives the payment status from the paid amount', () => {
    expect(paymentStatusOf('1270.00', '0')).toBe('unpaid');
    expect(paymentStatusOf('1270.00', '1000.00')).toBe('partial');
    expect(paymentStatusOf('1270.00', '1270.00')).toBe('paid');
    expect(outstandingOf('1270.00', '1000.00')).toBe('270.00');
    expect(outstandingOf('1270.00', '1300.00')).toBe('0.00');
  });

  it('computes estimated and actual profit and margins against the contract', () => {
    expect(profitability('2000000.00', '1500000.00', '1200000.00', false)).toEqual({
      contractValue: '2000000.00',
      plannedCost: '1500000.00',
      actualCost: '1200000.00',
      estimatedProfit: '500000.00',
      actualProfit: '800000.00',
      estimatedMargin: '25.0',
      actualMargin: '40.0',
      closed: false,
    });
  });

  it('leaves figures empty without a contract or a budget', () => {
    expect(profitability(null, null, '1000.00', false)).toMatchObject({
      estimatedProfit: null,
      actualProfit: null,
      actualMargin: null,
    });
    expect(profitability('3000.00', null, '1000.00', true)).toMatchObject({
      estimatedProfit: null,
      actualProfit: '2000.00',
      actualMargin: '66.7',
    });
  });
});
