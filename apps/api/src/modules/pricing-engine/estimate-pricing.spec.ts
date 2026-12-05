import { dec, toFixedString } from '../../common/decimal/decimal.js';
import {
  allocateToLast,
  calculateEstimate,
  calculateItem,
  requiredQuantity,
  type ItemInput,
} from './estimate-pricing.js';

const s = (d: { toString(): string }) => toFixedString(dec(d.toString()));

/** 25 m² of 60×60 floor tiling, built from the norm library. */
const floor: ItemInput = {
  quantity: '25',
  pricingMode: 'components',
  unitAdditionalCost: '150',
  materials: [
    { normQty: '4.5', wastePct: '0', unitPrice: '238' },
    { normQty: '0.3', wastePct: '0', unitPrice: '1180.5' },
    { normQty: '1', wastePct: '5', unitPrice: '8900' },
  ],
  labor: [
    { normHours: '0.8', hourlyRate: '6500' },
    { normHours: '0.15', hourlyRate: '3800' },
  ],
  equipment: [{ usageMode: 'fixed', usageQty: '1', rate: '4000' }],
};

describe('estimate pricing (e1)', () => {
  it('adds waste to the required material quantity', () => {
    expect(requiredQuantity('1', '5', '25').toString()).toBe('26.25');
    expect(requiredQuantity('0.333333', '7.5', '3').toString()).toBe('1.075');
  });

  it('prices a components item from its norms', () => {
    const item = calculateItem(floor);
    expect(item.materials.map((m) => [s(m.requiredQty), s(m.totalCost)])).toEqual([
      ['112.50', '26775.00'],
      ['7.50', '8853.75'],
      ['26.25', '233625.00'],
    ]);
    expect(item.labor.map((l) => s(l.totalCost))).toEqual(['130000.00', '14250.00']);
    expect(item.laborHours.toString()).toBe('23.75');
    // A fixed equipment norm does not scale with the quantity.
    expect(s(item.totalMachineCost)).toBe('4000.00');
    expect(s(item.totalAdditionalCost)).toBe('3750.00');
    expect(s(item.totalCost)).toBe('421253.75');
    expect(item.unitMaterialCost.toString()).toBe('10770.15');
  });

  it('prices a manual item from unit costs', () => {
    const item = calculateItem({
      quantity: '3',
      pricingMode: 'manual',
      unitAdditionalCost: '0',
      unitLaborCost: '1000.5',
      unitMaterialCost: '200',
      laborHoursPerUnit: '1.5',
      // Component lines are ignored in manual mode.
      materials: [{ normQty: '1', wastePct: '0', unitPrice: '999' }],
    });
    expect([item.totalLaborCost, item.totalMaterialCost, item.totalCost].map(s)).toEqual([
      '3001.50',
      '600.00',
      '3601.50',
    ]);
    expect(item.laborHours.toString()).toBe('4.5');
  });

  it('applies overhead, risk and profit in order and rounds VAT once', () => {
    const e = calculateEstimate(
      [floor],
      [
        { costClass: 'overhead', method: 'percent', base: 'direct', percent: '10' },
        { costClass: 'overhead', method: 'percent', base: 'running_total', percent: '3' },
        { costClass: 'profit', method: 'percent', base: 'running_total', percent: '15' },
      ],
      '27',
    );
    expect(e.additions.map(s)).toEqual(['42125.38', '13901.37', '71592.08']);
    expect(
      [
        e.directCost,
        e.overheadCost,
        e.totalCost,
        e.profit,
        e.netPrice,
        e.vatAmount,
        e.grossPrice,
      ].map(s),
    ).toEqual([
      '421253.75',
      '56026.75',
      '477280.50',
      '71592.08',
      '548872.58',
      '148195.60',
      '697068.18',
    ]);
    expect(e.sellingTotals.map(s)).toEqual(['548872.58']);
  });

  it('supports fixed amounts and category bases', () => {
    const e = calculateEstimate(
      [floor],
      [
        { costClass: 'indirect', method: 'fixed', base: 'direct', fixedAmount: '25000' },
        { costClass: 'indirect', method: 'percent', base: 'material', percent: '2' },
      ],
      '0',
    );
    expect(e.additions.map(s)).toEqual(['25000.00', '5385.08']);
    expect(s(e.indirectCost)).toBe('30385.08');
    expect(s(e.netPrice)).toBe(s(e.totalCost));
    expect(s(e.vatAmount)).toBe('0.00');
  });

  it('shares the net price over items so they add up exactly', () => {
    expect(allocateToLast(dec('100'), [dec(1), dec(1), dec(1)]).map(s)).toEqual([
      '33.33',
      '33.33',
      '33.34',
    ]);
    expect(allocateToLast(dec('50'), [dec(0), dec(0)]).map(s)).toEqual(['0.00', '50.00']);
    expect(allocateToLast(dec('50'), [])).toEqual([]);
  });
});
