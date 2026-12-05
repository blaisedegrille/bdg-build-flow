import type { CostEstimate, EstimateItem } from '@buildflow/contracts';
import { estimateWorkbook, renderEstimateHtml } from './estimate-documents.js';

const item: EstimateItem = {
  id: 'i1',
  sectionId: 's1',
  code: '42-001',
  name: 'Padlóburkolás <60×60>',
  description: null,
  unitId: 'u',
  unitCode: 'm2',
  quantity: '25.0000',
  pricingMode: 'components',
  templateId: null,
  notes: null,
  laborHours: '23.7500',
  laborHoursPerUnit: '0.950000',
  unitLaborCost: '5770.0000',
  unitMaterialCost: '10770.1500',
  unitMachineCost: '160.0000',
  unitAdditionalCost: '150.0000',
  totalLaborCost: '144250.00',
  totalMaterialCost: '269253.75',
  totalMachineCost: '4000.00',
  totalAdditionalCost: '3750.00',
  totalCost: '421253.75',
  sellingUnitPrice: '21954.90',
  sellingTotal: '548872.58',
  materials: [],
  labor: [],
  equipment: [],
};

const estimate: CostEstimate = {
  id: 'e1',
  estimateNo: 'KV-2026-0001',
  name: 'Fürdőszoba',
  status: 'finalized',
  customer: { id: 'c1', name: 'Kiss Péter' },
  project: null,
  currentRevisionId: 'r1',
  revisions: [],
  internal: true,
  createdAt: '2026-12-05T10:00:00Z',
  updatedAt: '2026-12-05T10:00:00Z',
  revision: {
    id: 'r1',
    revisionNo: 1,
    status: 'finalized',
    currency: 'HUF',
    vatRateId: null,
    vatRatePercent: '27.0000',
    notes: null,
    totals: {
      materialCost: '269253.75',
      laborCost: '144250.00',
      equipmentCost: '4000.00',
      otherDirectCost: '3750.00',
      directCost: '421253.75',
      indirectCost: '0.00',
      overheadCost: '56026.75',
      totalCost: '477280.50',
      profit: '71592.08',
    },
    additions: [
      {
        id: 'a1',
        kind: 'profit',
        costClass: 'profit',
        label: 'Nyereség',
        method: 'percent',
        base: 'running_total',
        percent: '15.0000',
        fixedAmount: null,
        calculatedAmount: '71592.08',
      },
    ],
    netPrice: '548872.58',
    vatAmount: '148195.60',
    grossPrice: '697068.18',
    totalLaborHours: '23.7500',
    calcEngineVersion: 'e1',
    calculatedAt: '2026-12-05T10:00:00Z',
    finalizedAt: '2026-12-05T10:00:00Z',
    finalizedBy: null,
    version: 3,
    sections: [
      {
        id: 's1',
        code: '42',
        name: 'Burkolás',
        workCategoryId: null,
        sortOrder: 10,
        subtotal: '421253.75',
        sellingTotal: '548872.58',
        items: [item],
      },
    ],
  },
};

const company = {
  name: 'Példa Kft.',
  addressLine: '2092 Budakeszi',
  taxNumber: null,
  contactLine: '',
  logoDataUri: null,
  primaryColor: 'red; }</style><script>',
};

describe('estimate documents', () => {
  it('keeps internal costs out of the customer-facing PDF', () => {
    const html = renderEstimateHtml(estimate, company, 'external');
    expect(html).toMatch(/548.872,58/);
    expect(html).toContain('Bruttó összesen');
    for (const internal of ['421 253,75', '421253,75', 'Önköltség', 'Rezsi', '10 770,15']) {
      expect(html.replace(/ | /g, ' ')).not.toContain(internal);
    }
    expect(html).toContain('Padlóburkolás &lt;60×60&gt;');
    // An invalid colour falls back to the default instead of breaking out of the style.
    expect(html).not.toContain('<script>');
  });

  it('shows the cost breakdown in the internal PDF', () => {
    const html = renderEstimateHtml(estimate, company, 'internal').replace(/ | /g, ' ');
    expect(html).toContain('Belső költségvetés');
    expect(html).toContain('Önköltség');
    expect(html).toContain('Nyereség (15%, halmozott)');
    // Profit appears once: as its addition, not again as a generic row.
    expect(html.match(/Nyereség/g)).toHaveLength(1);
  });

  it('falls back to the external layout when the estimate carries no internal figures', () => {
    const external = {
      ...estimate,
      internal: false,
      revision: { ...estimate.revision, totals: null },
    };
    expect(renderEstimateHtml(external, company, 'internal')).not.toContain('Önköltség');
  });

  it('builds a selling-price workbook for users without internal access', () => {
    const [sheet, ...rest] = estimateWorkbook({ ...estimate, internal: false });
    expect(rest).toEqual([]);
    const text = JSON.stringify(sheet);
    expect(text).toContain('548872.58');
    expect(text).not.toContain('421253.75');
    const internal = estimateWorkbook(estimate);
    expect(internal.map((s) => s.name)).toEqual(['Költségvetés', 'Anyagszükséglet']);
    expect(JSON.stringify(internal[0])).toContain('"Nyereség (15%)"');
  });
});
