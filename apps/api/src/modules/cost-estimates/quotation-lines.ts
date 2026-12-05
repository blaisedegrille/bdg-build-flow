/**
 * W2 step 3: quotation lines from a finalized estimate revision, at the chosen level of detail.
 *
 * The selling amounts already share overhead, risk and profit over the items in proportion to
 * direct cost, with the remainder on the last item (estimate-pricing.ts), so section and
 * lump-sum lines add up to the estimate's net price exactly. Item lines show quantity × unit
 * price; a unit price has 4 decimal places, so a line can be a few fillér off its share. That
 * difference is moved onto the last line whose quantity allows an exact price; if none does,
 * it stays and the UI shows the difference to the estimate.
 */
import type { CostEstimate, QuotationDetailLevel } from '@buildflow/contracts';
import { type Decimal, dec, round, sum, toFixedString } from '../../common/decimal/decimal.js';
import { lineNet } from '../pricing-engine/quotation-pricing.js';

export interface GeneratedLine {
  description: string;
  quantity: string;
  /** null: the lump-sum unit ("klt"). */
  unitId: string | null;
  unitCode: string;
  unitPrice: string;
  sourceSectionId: string | null;
  sourceItemId: string | null;
}

export const LUMP_SUM_UNIT = 'klt';

const price4 = (amount: Decimal, qty: Decimal) => round(amount.dividedBy(qty), 4);

const lumpSum = (
  description: string,
  amount: Decimal,
  sourceSectionId: string | null,
): GeneratedLine => ({
  description,
  quantity: '1',
  unitId: null,
  unitCode: LUMP_SUM_UNIT,
  unitPrice: toFixedString(amount, 4),
  sourceSectionId,
  sourceItemId: null,
});

export function quotationLines(
  estimate: CostEstimate,
  detail: QuotationDetailLevel,
): GeneratedLine[] {
  const r = estimate.revision;
  const sections = r.sections.filter((s) => s.items.length > 0);
  if (detail === 'lump_sum') {
    return [lumpSum(estimate.name, dec(r.netPrice), null)];
  }
  if (detail === 'sections') {
    return sections.map((s) =>
      lumpSum(s.code ? `${s.code} ${s.name}` : s.name, dec(s.sellingTotal), s.id),
    );
  }

  const lines = sections.flatMap((s) =>
    s.items.map((i): GeneratedLine => ({
      description: i.name,
      quantity: i.quantity,
      unitId: i.unitId,
      unitCode: i.unitCode,
      unitPrice: toFixedString(price4(dec(i.sellingTotal), dec(i.quantity)), 4),
      sourceSectionId: s.id,
      sourceItemId: i.id,
    })),
  );
  const nets = lines.map((l) => lineNet(l));
  const difference = dec(r.netPrice).minus(sum(nets));
  if (!difference.isZero()) {
    for (let i = lines.length - 1; i >= 0; i--) {
      const line = lines[i]!;
      const target = nets[i]!.plus(difference);
      if (target.isNegative()) continue;
      const price = price4(target, dec(line.quantity));
      if (lineNet({ quantity: line.quantity, unitPrice: price }).equals(target)) {
        lines[i] = { ...line, unitPrice: toFixedString(price, 4) };
        break;
      }
    }
  }
  return lines;
}
