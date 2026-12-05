/**
 * Budget arithmetic for W4 and W8 (pure, decimal.js). A budget version is a full set of
 * lines; a change order adds its estimate's lines to the active version, a reduction
 * subtracts them, an original replaces it.
 */
import {
  BUDGET_CATEGORIES,
  type ActualCosts,
  type BudgetCategory,
  type CostPerformance,
  type QuotationItemCategory,
  type QuotationKind,
} from '@buildflow/contracts';
import { type DecimalInput, dec, toFixedString } from '../../common/decimal/decimal.js';

export interface BudgetLineInput {
  phaseId: string | null;
  category: BudgetCategory;
  amount: DecimalInput;
}

export interface BudgetLineOutput {
  phaseId: string | null;
  category: BudgetCategory;
  amountNet: string;
}

const key = (l: { phaseId: string | null; category: BudgetCategory }) =>
  `${l.phaseId ?? ''}|${l.category}`;

/** Sums lines by phase and category; drops lines that come to zero. */
export function combineBudget(
  kind: QuotationKind,
  previous: BudgetLineInput[],
  delta: BudgetLineInput[],
): BudgetLineOutput[] {
  const totals = new Map<
    string,
    { phaseId: string | null; category: BudgetCategory; amount: ReturnType<typeof dec> }
  >();
  const add = (l: BudgetLineInput, sign: 1 | -1) => {
    const k = key(l);
    const current = totals.get(k) ?? { phaseId: l.phaseId, category: l.category, amount: dec(0) };
    current.amount = current.amount.plus(dec(l.amount).times(sign));
    totals.set(k, current);
  };
  if (kind !== 'original') previous.forEach((l) => add(l, 1));
  delta.forEach((l) => add(l, kind === 'reduction' ? -1 : 1));
  return [...totals.values()]
    .filter((l) => !l.amount.isZero())
    .map((l) => ({ phaseId: l.phaseId, category: l.category, amountNet: toFixedString(l.amount) }));
}

/** Budget category for a quotation line when no estimate is behind the quotation. */
export function categoryOfQuotationLine(category: QuotationItemCategory | null): BudgetCategory {
  switch (category) {
    case 'labor':
      return 'labor';
    case 'material':
      return 'material';
    case 'service':
      return 'subcontract';
    default:
      return 'other';
  }
}

/**
 * Budget against actual cost by category. Categories with neither a budget nor a cost are
 * left out; overhead is budget only.
 */
export function costPerformance(
  budget: Record<BudgetCategory, string> | null,
  actual: ActualCosts,
): CostPerformance {
  const rows = BUDGET_CATEGORIES.map((category) => {
    const planned = dec(budget?.[category] ?? 0);
    const spent = dec(category === 'overhead' ? 0 : (actual.byCategory[category] ?? 0));
    return { category, planned, spent };
  }).filter((r) => !r.planned.isZero() || !r.spent.isZero());
  const budgetTotal = rows.reduce((t, r) => t.plus(r.planned), dec(0));
  const actualTotal = dec(actual.total);
  return {
    rows: rows.map((r) => ({
      category: r.category,
      budget: toFixedString(r.planned),
      actual: toFixedString(r.spent),
      remaining: toFixedString(r.planned.minus(r.spent)),
    })),
    budgetTotal: toFixedString(budgetTotal),
    actualTotal: toFixedString(actualTotal),
    remaining: toFixedString(budgetTotal.minus(actualTotal)),
  };
}
