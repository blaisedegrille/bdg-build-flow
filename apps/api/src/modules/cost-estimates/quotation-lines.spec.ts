import type { CostEstimate, EstimateItem, EstimateSection } from '@buildflow/contracts';
import { describe, expect, it } from 'vitest';
import { dec, sum } from '../../common/decimal/decimal.js';
import { lineNet } from '../pricing-engine/quotation-pricing.js';
import { quotationLines } from './quotation-lines.js';

const item = (id: string, quantity: string, sellingTotal: string): EstimateItem =>
  ({
    id,
    name: `Tétel ${id}`,
    unitId: 'u-m2',
    unitCode: 'm2',
    quantity,
    sellingTotal,
  }) as EstimateItem;

const section = (id: string, code: string, items: EstimateItem[]): EstimateSection =>
  ({
    id,
    code,
    name: `Fejezet ${id}`,
    items,
    sellingTotal: sum(items.map((i) => i.sellingTotal)).toFixed(2),
  }) as EstimateSection;

const estimate = (netPrice: string, sections: EstimateSection[]): CostEstimate =>
  ({ name: 'Fürdőszoba', revision: { netPrice, sections } }) as unknown as CostEstimate;

const total = (lines: ReturnType<typeof quotationLines>) => sum(lines.map((l) => lineNet(l)));

describe('quotationLines', () => {
  const e = estimate('1334.57', [
    section('s1', '81', [item('a', '1000', '1234.57')]),
    section('s2', '42', [item('b', '1', '100.00')]),
    section('s3', '99', []),
  ]);

  it('makes one lump-sum line', () => {
    const lines = quotationLines(e, 'lump_sum');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ quantity: '1', unitCode: 'klt', unitPrice: '1334.5700' });
  });

  it('makes one line per section with items, adding up to the net price', () => {
    const lines = quotationLines(e, 'sections');
    expect(lines.map((l) => l.description)).toEqual(['81 Fejezet s1', '42 Fejezet s2']);
    expect(lines.map((l) => l.sourceSectionId)).toEqual(['s1', 's2']);
    expect(total(lines).toFixed(2)).toBe('1334.57');
  });

  it('moves the unit-price rounding difference of item lines onto a later line', () => {
    const lines = quotationLines(e, 'items');
    // 1234.57 / 1000 = 1.2346 → 1234.60, three fillér too much; the last line absorbs it.
    expect(lines[0]).toMatchObject({
      unitPrice: '1.2346',
      sourceItemId: 'a',
      sourceSectionId: 's1',
    });
    expect(lines[1]).toMatchObject({ unitPrice: '99.9700', sourceItemId: 'b' });
    expect(total(lines).toFixed(2)).toBe('1334.57');
  });

  it('leaves the difference when no line can absorb it exactly', () => {
    const lines = quotationLines(
      estimate('1234.57', [section('s1', '81', [item('a', '1000', '1234.57')])]),
      'items',
    );
    expect(lines[0]!.unitPrice).toBe('1.2346');
    expect(dec(total(lines)).minus('1234.57').toFixed(2)).toBe('0.03');
  });
});
