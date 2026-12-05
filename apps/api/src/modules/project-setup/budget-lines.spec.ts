import { describe, expect, it } from 'vitest';
import { categoryOfQuotationLine, combineBudget } from './budget-lines.js';

const previous = [
  { phaseId: 'p1', category: 'material' as const, amount: '1000.00' },
  { phaseId: null, category: 'overhead' as const, amount: '150.00' },
];
const delta = [
  { phaseId: 'p1', category: 'material' as const, amount: '200.50' },
  { phaseId: 'p1', category: 'material' as const, amount: '0.25' },
  { phaseId: 'p2', category: 'labor' as const, amount: '300.00' },
];

describe('combineBudget', () => {
  it('replaces the budget for an original quotation', () => {
    expect(combineBudget('original', previous, delta)).toEqual([
      { phaseId: 'p1', category: 'material', amountNet: '200.75' },
      { phaseId: 'p2', category: 'labor', amountNet: '300.00' },
    ]);
  });

  it('adds a change order to the active budget', () => {
    expect(combineBudget('change_order', previous, delta)).toEqual([
      { phaseId: 'p1', category: 'material', amountNet: '1200.75' },
      { phaseId: null, category: 'overhead', amountNet: '150.00' },
      { phaseId: 'p2', category: 'labor', amountNet: '300.00' },
    ]);
  });

  it('subtracts a reduction and drops lines that reach zero', () => {
    const out = combineBudget('reduction', previous, [
      { phaseId: null, category: 'overhead', amount: '150' },
      { phaseId: 'p1', category: 'material', amount: '400' },
    ]);
    expect(out).toEqual([{ phaseId: 'p1', category: 'material', amountNet: '600.00' }]);
  });
});

describe('categoryOfQuotationLine', () => {
  it('maps quotation categories to budget categories', () => {
    expect(
      ['labor', 'material', 'service', 'other', null].map((c) =>
        categoryOfQuotationLine(c as never),
      ),
    ).toEqual(['labor', 'material', 'subcontract', 'other', 'other']);
  });
});
