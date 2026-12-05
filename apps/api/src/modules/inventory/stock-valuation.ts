/**
 * Weighted average stock valuation (docs/architecture.md 4.9, ADR 0001). Pure, decimal.js.
 *
 * A stock row carries its quantity and its exact running value. Receipts add their cost;
 * issues take quantity × average, rounded to fillér, and the last unit out takes whatever
 * value is left, so rounding never leaves value on an empty shelf or makes it negative.
 */
import { type Decimal, type DecimalInput, dec, round } from '../../common/decimal/decimal.js';

export interface StockState {
  qty: DecimalInput;
  value: DecimalInput;
}

export interface Valued {
  qtyAfter: Decimal;
  valueAfter: Decimal;
  /** Positive: the value that moved. */
  totalCost: Decimal;
  /** 4 places; for an incoming movement the given cost, for an outgoing one the average. */
  unitCost: Decimal;
  avgAfter: Decimal;
}

export class InsufficientStockError extends Error {
  constructor(
    readonly available: Decimal,
    readonly requested: Decimal,
  ) {
    super(`Only ${available.toString()} on hand, ${requested.toString()} requested.`);
  }
}

export const averageCost = (qty: DecimalInput, value: DecimalInput): Decimal =>
  dec(qty).isZero() ? dec(0) : round(dec(value).dividedBy(dec(qty)), 4);

/** Stock in at `unitCost` (or exactly `totalCost`, e.g. a transfer carrying its value). */
export function valueIn(
  stock: StockState,
  qty: DecimalInput,
  cost: { unitCost: DecimalInput } | { totalCost: DecimalInput },
): Valued {
  const q = dec(qty);
  const totalCost =
    'totalCost' in cost ? round(dec(cost.totalCost)) : round(q.times(dec(cost.unitCost)));
  const unitCost =
    'unitCost' in cost ? round(dec(cost.unitCost), 4) : round(totalCost.dividedBy(q), 4);
  const qtyAfter = dec(stock.qty).plus(q);
  const valueAfter = dec(stock.value).plus(totalCost);
  return { qtyAfter, valueAfter, totalCost, unitCost, avgAfter: averageCost(qtyAfter, valueAfter) };
}

/** Stock out at the current average; refuses to go below zero. */
export function valueOut(stock: StockState, qty: DecimalInput): Valued {
  const q = dec(qty);
  const onHand = dec(stock.qty);
  if (q.greaterThan(onHand)) throw new InsufficientStockError(onHand, q);
  const value = dec(stock.value);
  const qtyAfter = onHand.minus(q);
  const totalCost = qtyAfter.isZero()
    ? value
    : minOf(round(value.times(q).dividedBy(onHand)), value);
  const valueAfter = value.minus(totalCost);
  return {
    qtyAfter,
    valueAfter,
    totalCost,
    unitCost: averageCost(onHand, value),
    avgAfter: qtyAfter.isZero() ? averageCost(onHand, value) : averageCost(qtyAfter, valueAfter),
  };
}

function minOf(a: Decimal, b: Decimal): Decimal {
  return a.lessThan(b) ? a : b;
}

/**
 * Value of a return from a project: at the project's own net issue cost of the material,
 * so the return undoes exactly what was charged. Returning everything still on the project
 * takes the whole remaining amount.
 */
export function returnValue(
  issued: { qty: DecimalInput; cost: DecimalInput },
  qty: DecimalInput,
): { totalCost: Decimal; unitCost: Decimal } {
  const q = dec(qty);
  const netQty = dec(issued.qty);
  const netCost = dec(issued.cost);
  if (q.greaterThan(netQty)) throw new InsufficientStockError(netQty, q);
  const totalCost = q.equals(netQty) ? netCost : round(netCost.times(q).dividedBy(netQty));
  return { totalCost, unitCost: averageCost(netQty, netCost) };
}
