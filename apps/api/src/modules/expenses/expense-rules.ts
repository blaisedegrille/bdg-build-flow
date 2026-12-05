/** Expense line arithmetic (W7), pure and in decimal.js. */
import { type Decimal, dec, round, sum, toFixedString } from '../../common/decimal/decimal.js';

export interface LineAmounts {
  net: string;
  vat: string;
  gross: string;
}

/**
 * Net = quantity × unit price, VAT = net × rate, each rounded to fillér; gross is their
 * sum, so a line always adds up exactly.
 */
export function lineAmounts(
  quantity: string,
  unitPriceNet: string,
  vatPercent: string,
): LineAmounts {
  const net: Decimal = round(dec(quantity).times(dec(unitPriceNet)));
  const vat: Decimal = round(net.times(dec(vatPercent)).dividedBy(100));
  return { net: toFixedString(net), vat: toFixedString(vat), gross: toFixedString(net.plus(vat)) };
}

/** Header totals: the sums of the lines. */
export function totals(lines: LineAmounts[]): LineAmounts {
  return {
    net: toFixedString(sum(lines.map((l) => l.net))),
    vat: toFixedString(sum(lines.map((l) => l.vat))),
    gross: toFixedString(sum(lines.map((l) => l.gross))),
  };
}
