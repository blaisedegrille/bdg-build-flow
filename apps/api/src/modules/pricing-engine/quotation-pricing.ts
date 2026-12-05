/**
 * Quotation pricing: the only place where quotation line, discount and VAT amounts are
 * calculated (docs/architecture.md 2.4). Pure functions on Decimal.
 *
 * Rules (engine version `q1`, ADR 0001 decision 9):
 * - Line net = quantity × unit price × (1 − line discount %), rounded half-up to 2 places.
 * - A document discount (percent of the subtotal, or a fixed amount capped at the subtotal)
 *   is rounded once, then shared out over the lines in proportion to their net amounts.
 *   Each share is rounded; the rounding remainder goes to the largest line, so the shares
 *   always add up to the discount exactly.
 * - VAT is calculated and rounded per line on (line net − its discount share).
 * - Document totals are sums of the rounded line amounts.
 */
import { type Decimal, type DecimalInput, dec, round, sum } from '../../common/decimal/decimal.js';

export const QUOTATION_CALC_ENGINE_VERSION = 'q1';

export type DiscountType = 'none' | 'percent' | 'amount';

export interface PricingLineInput {
  quantity: DecimalInput;
  unitPrice: DecimalInput;
  /** 0–100. */
  discountPercent?: DecimalInput;
  /** 0–100. */
  vatRatePercent: DecimalInput;
  vatRateCode: string;
}

export interface PricedLine {
  netAmount: Decimal;
  documentDiscountAmount: Decimal;
  vatAmount: Decimal;
  grossAmount: Decimal;
}

export interface VatGroup {
  vatRateCode: string;
  vatRatePercent: Decimal;
  netAmount: Decimal;
  vatAmount: Decimal;
  grossAmount: Decimal;
}

export interface PricedDocument {
  lines: PricedLine[];
  /** Σ line net, before the document discount. */
  subtotal: Decimal;
  discountTotal: Decimal;
  /** Subtotal − discount. */
  netTotal: Decimal;
  vatTotal: Decimal;
  grossTotal: Decimal;
  vatBreakdown: VatGroup[];
}

const HUNDRED = dec(100);

export function lineNet(
  line: Pick<PricingLineInput, 'quantity' | 'unitPrice' | 'discountPercent'>,
): Decimal {
  const discount = dec(line.discountPercent ?? 0);
  const factor = HUNDRED.minus(discount).dividedBy(HUNDRED);
  return round(dec(line.quantity).times(dec(line.unitPrice)).times(factor));
}

/** The rounded document discount for a subtotal. */
export function documentDiscount(
  subtotal: Decimal,
  type: DiscountType,
  value: DecimalInput,
): Decimal {
  if (type === 'none') return dec(0);
  const v = dec(value);
  if (type === 'percent') return round(subtotal.times(v).dividedBy(HUNDRED));
  return round(v.greaterThan(subtotal) ? subtotal : v);
}

/**
 * Shares `amount` over `weights` in proportion, rounded to 2 places; the remainder goes to
 * the largest weight (the first one on a tie). Zero weights get nothing.
 */
export function allocate(amount: Decimal, weights: Decimal[]): Decimal[] {
  const total = sum(weights);
  if (amount.isZero() || total.isZero()) return weights.map(() => dec(0));
  const shares = weights.map((w) => round(amount.times(w).dividedBy(total)));
  const remainder = amount.minus(sum(shares));
  if (!remainder.isZero()) {
    let largest = 0;
    weights.forEach((w, i) => {
      if (w.greaterThan(weights[largest]!)) largest = i;
    });
    shares[largest] = shares[largest]!.plus(remainder);
  }
  return shares;
}

export function priceQuotation(
  lines: PricingLineInput[],
  discountType: DiscountType = 'none',
  discountValue: DecimalInput = 0,
): PricedDocument {
  const nets = lines.map((l) => lineNet(l));
  const subtotal = sum(nets);
  const discountTotal = documentDiscount(subtotal, discountType, discountValue);
  const shares = allocate(discountTotal, nets);

  const priced: PricedLine[] = lines.map((line, i) => {
    const netAmount = nets[i]!;
    const documentDiscountAmount = shares[i]!;
    const base = netAmount.minus(documentDiscountAmount);
    const vatAmount = round(base.times(dec(line.vatRatePercent)).dividedBy(HUNDRED));
    return { netAmount, documentDiscountAmount, vatAmount, grossAmount: base.plus(vatAmount) };
  });

  const groups = new Map<string, VatGroup>();
  priced.forEach((p, i) => {
    const line = lines[i]!;
    const key = `${line.vatRateCode}|${dec(line.vatRatePercent).toString()}`;
    const group = groups.get(key) ?? {
      vatRateCode: line.vatRateCode,
      vatRatePercent: dec(line.vatRatePercent),
      netAmount: dec(0),
      vatAmount: dec(0),
      grossAmount: dec(0),
    };
    group.netAmount = group.netAmount.plus(p.netAmount.minus(p.documentDiscountAmount));
    group.vatAmount = group.vatAmount.plus(p.vatAmount);
    group.grossAmount = group.grossAmount.plus(p.grossAmount);
    groups.set(key, group);
  });

  const netTotal = subtotal.minus(discountTotal);
  const vatTotal = sum(priced.map((p) => p.vatAmount));
  return {
    lines: priced,
    subtotal,
    discountTotal,
    netTotal,
    vatTotal,
    grossTotal: netTotal.plus(vatTotal),
    vatBreakdown: [...groups.values()].sort((a, b) =>
      b.vatRatePercent.comparedTo(a.vatRatePercent),
    ),
  };
}
