import { type QuotationPdfData, quotationFooter, renderQuotationHtml } from './quotation-pdf.js';

const base: QuotationPdfData = {
  quotationNo: 'AJ-2026-0001',
  revisionNo: 1,
  kind: 'original',
  title: 'Fürdőszoba <script>alert(1)</script>',
  description: null,
  notes: 'első sor\nmásodik sor',
  paymentTerms: null,
  issueDate: '2026-12-05',
  validUntil: '2027-01-04',
  currency: 'HUF',
  company: {
    name: 'Példa Kft.',
    taxNumber: '12345678-2-41',
    address: {},
    phone: null,
    email: null,
  },
  customer: {
    name: 'Szabó "Péter"',
    taxNumber: null,
    address: { city: 'Budakeszi' },
    phone: null,
    email: null,
  },
  projectLabel: null,
  logoDataUri: null,
  primaryColor: '#2e7d32',
  items: [
    {
      description: 'Bontás',
      quantity: '12.5000',
      unitCode: 'm2',
      unitPrice: '4500.0000',
      discountPercent: '0.0000',
      vatRateCode: '27%',
      netAmount: '56250.00',
    },
  ],
  subtotal: '56250.00',
  discountTotal: '0.00',
  netTotal: '56250.00',
  vatTotal: '15187.50',
  grossTotal: '71437.50',
  vatBreakdown: [{ vatRateCode: '27%', netAmount: '56250.00', vatAmount: '15187.50' }],
  reverseCharge: false,
  draft: false,
};

describe('renderQuotationHtml', () => {
  it('escapes user text and keeps line breaks', () => {
    const html = renderQuotationHtml(base);
    expect(html).not.toContain('<script>');
    expect(html).toContain('Fürdőszoba &lt;script&gt;');
    expect(html).toContain('Szabó &quot;Péter&quot;');
    expect(html).toContain('első sor<br>második sor');
  });

  it('prints Hungarian amounts and hides empty discount columns', () => {
    const html = renderQuotationHtml(base);
    expect(html).toContain('71\u202f437,50&nbsp;Ft');
    expect(html).toContain('>12,5<');
    expect(html).not.toContain('Kedv.');
    expect(html).not.toContain('Kedvezmény');
    expect(html).not.toContain('TERVEZET');
  });

  it('marks drafts, change orders and reverse charge', () => {
    const html = renderQuotationHtml({
      ...base,
      draft: true,
      kind: 'change_order',
      reverseCharge: true,
    });
    expect(html).toContain('TERVEZET');
    expect(html).toContain('Pótmunka-ajánlat');
    expect(html).toContain('Fordított adózás');
  });

  it('only embeds data: image logos and a valid colour', () => {
    const html = renderQuotationHtml({
      ...base,
      logoDataUri: 'https://evil.example/x.png',
      primaryColor: 'red;} body{display:none',
    });
    expect(html).not.toContain('evil.example');
    expect(html).not.toContain('display:none');
    expect(quotationFooter('AJ-<1>', 2)).toContain('AJ-&lt;1&gt; · 2. változat');
  });
});
