import { dec } from '../../common/decimal/decimal.js';
import { allocate, documentDiscount, lineNet, priceQuotation } from './quotation-pricing.js';

const vat27 = { vatRatePercent: '27', vatRateCode: '27' };
const vat5 = { vatRatePercent: '5', vatRateCode: '5' };

describe('quotation pricing', () => {
  it('rounds line net half-up after the line discount', () => {
    expect(lineNet({ quantity: '3', unitPrice: '0.335' }).toFixed(2)).toBe('1.01');
    expect(lineNet({ quantity: '12.5', unitPrice: '4990', discountPercent: '10' }).toFixed(2)).toBe(
      '56137.50',
    );
    expect(lineNet({ quantity: '1', unitPrice: '0.005' }).toFixed(2)).toBe('0.01');
  });

  it('calculates VAT per line and sums rounded lines', () => {
    // Per-line rounding: 3 × round(0.01 × 27%) = 0, while VAT on the total would be 0.01.
    const doc = priceQuotation([
      { quantity: '1', unitPrice: '0.01', ...vat27 },
      { quantity: '1', unitPrice: '0.01', ...vat27 },
      { quantity: '1', unitPrice: '0.01', ...vat27 },
    ]);
    expect(doc.netTotal.toFixed(2)).toBe('0.03');
    expect(doc.vatTotal.toFixed(2)).toBe('0.00');
    expect(doc.grossTotal.toFixed(2)).toBe('0.03');
  });

  it('prices a typical renovation quotation', () => {
    const doc = priceQuotation([
      { quantity: '24.5', unitPrice: '8500', ...vat27 }, // 208 250
      { quantity: '1', unitPrice: '185000', discountPercent: '5', ...vat27 }, // 175 750
      { quantity: '10', unitPrice: '1234.5', ...vat5 }, // 12 345
    ]);
    expect(doc.subtotal.toFixed(2)).toBe('396345.00');
    expect(doc.vatTotal.toFixed(2)).toBe('104297.25'); // 56227.50 + 47452.50 + 617.25
    expect(doc.grossTotal.toFixed(2)).toBe('500642.25');
    expect(
      doc.vatBreakdown.map((g) => [g.vatRateCode, g.netAmount.toFixed(2), g.vatAmount.toFixed(2)]),
    ).toEqual([
      ['27', '384000.00', '103680.00'],
      ['5', '12345.00', '617.25'],
    ]);
  });

  it('shares a document discount over the lines, exactly', () => {
    const doc = priceQuotation(
      [
        { quantity: '1', unitPrice: '100', ...vat27 },
        { quantity: '1', unitPrice: '100', ...vat27 },
        { quantity: '1', unitPrice: '100', ...vat5 },
      ],
      'amount',
      '100',
    );
    const shares = doc.lines.map((l) => l.documentDiscountAmount.toFixed(2));
    expect(shares).toEqual(['33.34', '33.33', '33.33']);
    expect(doc.discountTotal.toFixed(2)).toBe('100.00');
    expect(doc.netTotal.toFixed(2)).toBe('200.00');
    // VAT on the discounted bases: 66.66 × 27% = 18.00, 66.67 × 27% = 18.00, 66.67 × 5% = 3.33
    expect(doc.lines.map((l) => l.vatAmount.toFixed(2))).toEqual(['18.00', '18.00', '3.33']);
    expect(doc.grossTotal.toFixed(2)).toBe('239.33');
  });

  it('caps an amount discount at the subtotal and rounds a percent discount', () => {
    expect(documentDiscount(dec('50'), 'amount', '80').toFixed(2)).toBe('50.00');
    expect(documentDiscount(dec('333.33'), 'percent', '10').toFixed(2)).toBe('33.33');
    expect(documentDiscount(dec('333.33'), 'none', '10').toFixed(2)).toBe('0.00');
  });

  it('gives nothing to zero-value lines and handles an empty document', () => {
    expect(allocate(dec('10'), [dec('0'), dec('5'), dec('5')]).map((d) => d.toFixed(2))).toEqual([
      '0.00',
      '5.00',
      '5.00',
    ]);
    const empty = priceQuotation([], 'percent', '10');
    expect(empty.grossTotal.toFixed(2)).toBe('0.00');
    expect(empty.vatBreakdown).toEqual([]);
  });
});
