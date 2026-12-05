import type { QuotationKind, QuotationPartySnapshot } from '@buildflow/contracts';
import { esc, escMultiline, formatDate, formatDecimal } from '../pdf/html.js';

export interface QuotationPdfItem {
  description: string;
  quantity: string;
  unitCode: string;
  unitPrice: string;
  discountPercent: string;
  vatRateCode: string;
  netAmount: string;
}

export interface QuotationPdfData {
  quotationNo: string;
  revisionNo: number;
  kind: QuotationKind;
  title: string;
  description: string | null;
  notes: string | null;
  paymentTerms: string | null;
  issueDate: string;
  validUntil: string;
  currency: string;
  company: QuotationPartySnapshot;
  customer: QuotationPartySnapshot;
  projectLabel: string | null;
  /** `data:` URI; other URLs would be blocked by the renderer anyway. */
  logoDataUri: string | null;
  primaryColor: string;
  items: QuotationPdfItem[];
  subtotal: string;
  discountTotal: string;
  netTotal: string;
  vatTotal: string;
  grossTotal: string;
  vatBreakdown: { vatRateCode: string; netAmount: string; vatAmount: string }[];
  /** Set when a line uses a reverse-charge VAT rate (fordított adózás). */
  reverseCharge: boolean;
  /** Unsent drafts carry a watermark. */
  draft: boolean;
}

const TITLES: Record<QuotationKind, string> = {
  original: 'Árajánlat',
  change_order: 'Pótmunka-ajánlat',
  reduction: 'Elmaradó munkák ajánlata',
};

const HEX = /^#[0-9a-f]{6}$/i;

function currencyLabel(currency: string): string {
  return currency === 'HUF' ? 'Ft' : currency;
}

function party(p: QuotationPartySnapshot): string {
  const a = p.address;
  const cityLine = [a.postalCode, a.city].filter(Boolean).join(' ');
  const lines = [
    `<strong>${esc(p.name)}</strong>`,
    [cityLine, a.street].filter(Boolean).map(esc).join(', '),
    p.taxNumber ? `Adószám: ${esc(p.taxNumber)}` : '',
    p.euVatNumber ? `Közösségi adószám: ${esc(p.euVatNumber)}` : '',
    p.registrationNumber ? `Cégjegyzékszám: ${esc(p.registrationNumber)}` : '',
    p.contactName ? `Kapcsolattartó: ${esc(p.contactName)}` : '',
    [p.phone, p.email].filter(Boolean).map(esc).join(' · '),
    p.bankAccount ? `Bankszámla: ${esc(p.bankAccount)}` : '',
  ];
  return lines.filter(Boolean).join('<br>');
}

/** The footer Chromium prints on every page. */
export function quotationFooter(quotationNo: string, revisionNo: number): string {
  return `<div style="width:100%;padding:0 14mm;font:7.5pt 'DejaVu Sans',sans-serif;color:#666;display:flex;justify-content:space-between">
    <span>${esc(quotationNo)} · ${revisionNo}. változat</span>
    <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
}

export function renderQuotationHtml(d: QuotationPdfData): string {
  const color = HEX.test(d.primaryColor) ? d.primaryColor : '#2e7d32';
  const cur = currencyLabel(d.currency);
  const money = (v: string) => `${formatDecimal(v)}&nbsp;${esc(cur)}`;
  const anyLineDiscount = d.items.some((i) => formatDecimal(i.discountPercent, 0, true) !== '0');

  const rows = d.items
    .map(
      (item, i) => `<tr>
        <td class="n">${i + 1}.</td>
        <td>${escMultiline(item.description)}</td>
        <td class="num">${formatDecimal(item.quantity, 0, true)}</td>
        <td>${esc(item.unitCode)}</td>
        <td class="num">${formatDecimal(item.unitPrice, 2)}</td>
        ${anyLineDiscount ? `<td class="num">${formatDecimal(item.discountPercent, 0, true)}%</td>` : ''}
        <td class="num">${esc(item.vatRateCode)}</td>
        <td class="num">${formatDecimal(item.netAmount)}</td>
      </tr>`,
    )
    .join('');

  const vatRows = d.vatBreakdown
    .map(
      (g) =>
        `<tr><td>ÁFA ${esc(g.vatRateCode)} (alap: ${money(g.netAmount)})</td><td class="num">${money(g.vatAmount)}</td></tr>`,
    )
    .join('');

  const hasDiscount = formatDecimal(d.discountTotal) !== '0,00';

  return `<!DOCTYPE html>
<html lang="hu"><head><meta charset="utf-8"><title>${esc(d.quotationNo)}</title>
<style>
  @page { size: A4; margin: 16mm 14mm 18mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 9pt/1.45 'DejaVu Sans', 'Noto Sans', sans-serif; color: #1b1b1b; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 12mm;
           padding-bottom: 5mm; border-bottom: 2px solid ${color}; }
  header img { max-height: 18mm; max-width: 60mm; display: block; margin-bottom: 3mm; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-size: 18pt; font-weight: 700; color: ${color}; }
  .doc .no { font-size: 11pt; font-weight: 700; margin-top: 1mm; }
  .parties { display: flex; gap: 10mm; margin: 6mm 0; }
  .parties > div { flex: 1; }
  .label { font-size: 7.5pt; text-transform: uppercase; letter-spacing: .06em; color: #666; margin-bottom: 1mm; }
  .meta { display: flex; gap: 8mm; margin-bottom: 5mm; }
  h2 { font-size: 12pt; margin: 0 0 2mm; }
  p { margin: 0 0 3mm; }
  table { width: 100%; border-collapse: collapse; }
  table.items th { text-align: left; font-size: 7.5pt; color: #555; border-bottom: 1px solid #999; padding: 1.5mm 1.5mm; }
  table.items td { padding: 1.8mm 1.5mm; border-bottom: 0.5px solid #ddd; vertical-align: top; }
  table.items tr { page-break-inside: avoid; }
  .num { text-align: right; white-space: nowrap; }
  th.num { text-align: right; }
  .n { color: #777; width: 7mm; }
  .totals { width: 95mm; margin: 4mm 0 0 auto; page-break-inside: avoid; }
  .totals td { padding: 1mm 1.5mm; }
  .totals .gross td { border-top: 1.5px solid ${color}; font-size: 11pt; font-weight: 700; padding-top: 2mm; }
  .notes { margin-top: 7mm; page-break-inside: avoid; }
  .notes > div { margin-bottom: 4mm; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 72pt; font-weight: 700;
           color: rgba(200, 0, 0, .10); transform: rotate(-30deg); }
</style></head>
<body>
${d.draft ? '<div class="draft">TERVEZET</div>' : ''}
<header>
  <div>
    ${d.logoDataUri?.startsWith('data:image/') ? `<img src="${esc(d.logoDataUri)}" alt="">` : ''}
    ${party(d.company)}
  </div>
  <div class="doc">
    <h1>${TITLES[d.kind]}</h1>
    <div class="no">${esc(d.quotationNo)}</div>
    <div>${d.revisionNo}. változat</div>
  </div>
</header>

<div class="parties">
  <div><div class="label">Ajánlatkérő</div>${party(d.customer)}</div>
  <div>
    <div class="meta">
      <div><div class="label">Kelt</div>${formatDate(d.issueDate)}</div>
      <div><div class="label">Érvényes</div>${formatDate(d.validUntil)}</div>
    </div>
    ${d.projectLabel ? `<div class="label">Projekt</div>${esc(d.projectLabel)}` : ''}
  </div>
</div>

<h2>${esc(d.title)}</h2>
${d.description ? `<p>${escMultiline(d.description)}</p>` : ''}

<table class="items">
  <thead><tr>
    <th></th><th>Megnevezés</th><th class="num">Menny.</th><th>Egys.</th><th class="num">Nettó egységár</th>
    ${anyLineDiscount ? '<th class="num">Kedv.</th>' : ''}<th class="num">ÁFA</th><th class="num">Nettó összeg</th>
  </tr></thead>
  <tbody>${rows}</tbody>
</table>

<table class="totals">
  ${hasDiscount ? `<tr><td>Részösszeg</td><td class="num">${money(d.subtotal)}</td></tr><tr><td>Kedvezmény</td><td class="num">−${money(d.discountTotal)}</td></tr>` : ''}
  <tr><td>Nettó összesen</td><td class="num">${money(d.netTotal)}</td></tr>
  ${vatRows}
  <tr class="gross"><td>Bruttó összesen</td><td class="num">${money(d.grossTotal)}</td></tr>
</table>

<div class="notes">
  ${d.reverseCharge ? '<div><strong>Fordított adózás</strong> (Áfa tv. 142. §): az adót a megrendelő fizeti.</div>' : ''}
  ${d.paymentTerms ? `<div><div class="label">Fizetési feltételek</div>${escMultiline(d.paymentTerms)}</div>` : ''}
  ${d.notes ? `<div><div class="label">Megjegyzések</div>${escMultiline(d.notes)}</div>` : ''}
</div>
</body></html>`;
}
