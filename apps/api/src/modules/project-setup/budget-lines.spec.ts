import { describe, expect, it } from 'vitest';
import { categoryOfQuotationLine, combineBudget, costPerformance } from './budget-lines.js';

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

describe('costPerformance', () => {
  const zero = {
    material: '0.00',
    labor: '0.00',
    equipment: '0.00',
    subcontract: '0.00',
    other: '0.00',
  };
  it('compares budget and actual by category and keeps overhead budget-only', () => {
    const p = costPerformance(
      {
        material: '1000.00',
        labor: '500.00',
        equipment: '0.00',
        subcontract: '0.00',
        other: '0.00',
        overhead: '200.00',
      },
      { byCategory: { ...zero, material: '1200.10', other: '50.00' }, total: '1250.10' },
    );
    expect(p.rows).toEqual([
      { category: 'material', budget: '1000.00', actual: '1200.10', remaining: '-200.10' },
      { category: 'labor', budget: '500.00', actual: '0.00', remaining: '500.00' },
      { category: 'other', budget: '0.00', actual: '50.00', remaining: '-50.00' },
      { category: 'overhead', budget: '200.00', actual: '0.00', remaining: '200.00' },
    ]);
    expect(p).toMatchObject({
      budgetTotal: '1700.00',
      actualTotal: '1250.10',
      remaining: '449.90',
    });
  });

  it('works without a budget', () => {
    const p = costPerformance(null, { byCategory: { ...zero, labor: '10.00' }, total: '10.00' });
    expect(p).toMatchObject({ budgetTotal: '0.00', remaining: '-10.00' });
    expect(p.rows).toHaveLength(1);
  });
});
