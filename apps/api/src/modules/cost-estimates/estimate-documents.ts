/**
 * Cost estimate exports, as pure functions of the estimate the API returns:
 * - the external PDF shows selling prices only (direct cost plus its share of additions);
 * - the internal PDF and the Excel workbook (for users with view-internal) show the cost
 *   breakdown, the additions and the margin.
 */
import type { CostEstimate, EstimateItem } from '@buildflow/contracts';
import { dec, sum, toFixedString } from '../../common/decimal/decimal.js';
import type { Cell, Sheet } from '../../common/xlsx/xlsx.js';
import { esc, escMultiline, formatDate, formatDecimal } from '../pdf/html.js';

export type EstimateVariant = 'internal' | 'external';

export interface EstimateCompany {
  name: string;
  addressLine: string;
  taxNumber: string | null;
  contactLine: string;
  logoDataUri: string | null;
  primaryColor: string;
}

const HEX = /^#[0-9a-f]{6}$/i;

const STATUS: Record<string, string> = {
  draft: 'Tervezet',
  finalized: 'Végleges',
  superseded: 'Lecserélt változat',
  archived: 'Archivált',
};

function currencyLabel(currency: string): string {
  return currency === 'HUF' ? 'Ft' : currency;
}

/** The footer Chromium prints on every page. */
export function estimateFooter(e: CostEstimate, variant: EstimateVariant): string {
  return `<div style="width:100%;padding:0 12mm;font:7.5pt 'DejaVu Sans',sans-serif;color:#666;display:flex;justify-content:space-between">
    <span>${esc(e.estimateNo)} · ${e.revision.revisionNo}. változat${variant === 'internal' ? ' · BELSŐ' : ''}</span>
    <span><span class="pageNumber"></span> / <span class="totalPages"></span></span></div>`;
}

export function renderEstimateHtml(
  e: CostEstimate,
  company: EstimateCompany,
  variant: EstimateVariant,
): string {
  const r = e.revision;
  const internal = variant === 'internal' && e.internal && r.totals !== null;
  const color = HEX.test(company.primaryColor) ? company.primaryColor : '#2e7d32';
  const cur = currencyLabel(r.currency);
  const money = (v: string | null) => (v === null ? '' : `${formatDecimal(v)}&nbsp;${esc(cur)}`);
  const num = (v: string | null) => (v === null ? '' : formatDecimal(v));
  const qty = (v: string) => formatDecimal(v, 4, true);

  const itemRow = (item: EstimateItem, n: string) =>
    internal
      ? `<tr>
          <td class="n">${n}</td>
          <td><strong>${esc(item.name)}</strong>${item.code ? ` <span class="code">${esc(item.code)}</span>` : ''}
            ${item.description ? `<div class="desc">${escMultiline(item.description)}</div>` : ''}</td>
          <td class="num">${qty(item.quantity)}</td><td>${esc(item.unitCode)}</td>
          <td class="num">${num(item.unitMaterialCost)}</td>
          <td class="num">${num(item.unitLaborCost)}</td>
          <td class="num">${num(item.unitMachineCost)}</td>
          <td class="num">${num(item.unitAdditionalCost)}</td>
          <td class="num">${num(item.totalCost)}</td>
        </tr>`
      : `<tr>
          <td class="n">${n}</td>
          <td><strong>${esc(item.name)}</strong>${item.code ? ` <span class="code">${esc(item.code)}</span>` : ''}
            ${item.description ? `<div class="desc">${escMultiline(item.description)}</div>` : ''}</td>
          <td class="num">${qty(item.quantity)}</td><td>${esc(item.unitCode)}</td>
          <td class="num">${num(item.sellingUnitPrice)}</td>
          <td class="num">${num(item.sellingTotal)}</td>
        </tr>`;

  const head = internal
    ? `<th></th><th>Tétel</th><th class="num">Menny.</th><th>Egys.</th><th class="num">Anyag/egys.</th>
       <th class="num">Díj/egys.</th><th class="num">Gép/egys.</th><th class="num">Egyéb/egys.</th><th class="num">Közvetlen költség</th>`
    : `<th></th><th>Tétel</th><th class="num">Menny.</th><th>Egys.</th><th class="num">Egységár</th><th class="num">Összeg</th>`;
  const span = internal ? 8 : 5;

  const body = r.sections
    .map((s, si) => {
      const rows = s.items.map((item, ii) => itemRow(item, `${si + 1}.${ii + 1}.`)).join('');
      const total = internal ? s.subtotal : s.sellingTotal;
      return `<tbody class="section">
        <tr class="sec"><td class="n">${si + 1}.</td><td colspan="${span}">${s.code ? `${esc(s.code)} ` : ''}${esc(s.name)}</td></tr>
        ${rows}
        <tr class="subtotal"><td></td><td colspan="${span - 1}">${esc(s.name)} összesen</td><td class="num">${money(total)}</td></tr>
      </tbody>`;
    })
    .join('');

  const t = r.totals;
  const additionRows = (list: CostEstimate['revision']['additions']) =>
    list
      .map(
        (a) =>
          `<tr><td>${esc(a.label)}${a.method === 'percent' && a.percent ? ` (${formatDecimal(a.percent, 4, true)}%${a.base === 'running_total' ? ', halmozott' : ''})` : ''}</td><td class="num">${money(a.calculatedAmount)}</td></tr>`,
      )
      .join('');
  const summary =
    internal && t
      ? `<table class="totals">
          <tr><td>Anyagköltség</td><td class="num">${money(t.materialCost)}</td></tr>
          <tr><td>Munkadíj</td><td class="num">${money(t.laborCost)}</td></tr>
          <tr><td>Gépköltség</td><td class="num">${money(t.equipmentCost)}</td></tr>
          <tr><td>Egyéb közvetlen költség</td><td class="num">${money(t.otherDirectCost)}</td></tr>
          <tr class="strong"><td>Közvetlen költség</td><td class="num">${money(t.directCost)}</td></tr>
          ${additionRows(r.additions.filter((a) => a.costClass !== 'profit'))}
          <tr class="strong"><td>Önköltség</td><td class="num">${money(t.totalCost)}</td></tr>
          ${additionRows(r.additions.filter((a) => a.costClass === 'profit'))}
          <tr class="strong"><td>Nettó eladási ár</td><td class="num">${money(r.netPrice)}</td></tr>
          <tr><td>ÁFA (${formatDecimal(r.vatRatePercent, 4, true)}%)</td><td class="num">${money(r.vatAmount)}</td></tr>
          <tr class="gross"><td>Bruttó eladási ár</td><td class="num">${money(r.grossPrice)}</td></tr>
          <tr><td>Munkaóra összesen</td><td class="num">${formatDecimal(r.totalLaborHours, 2, true)} óra</td></tr>
        </table>`
      : `<table class="totals">
          <tr><td>Nettó összesen</td><td class="num">${money(r.netPrice)}</td></tr>
          <tr><td>ÁFA (${formatDecimal(r.vatRatePercent, 4, true)}%)</td><td class="num">${money(r.vatAmount)}</td></tr>
          <tr class="gross"><td>Bruttó összesen</td><td class="num">${money(r.grossPrice)}</td></tr>
        </table>`;

  return `<!DOCTYPE html>
<html lang="hu"><head><meta charset="utf-8"><title>${esc(e.estimateNo)}</title>
<style>
  @page { size: A4 ${internal ? 'landscape' : 'portrait'}; margin: 14mm 12mm 16mm; }
  * { box-sizing: border-box; }
  body { margin: 0; font: 8.5pt/1.4 'DejaVu Sans', 'Noto Sans', sans-serif; color: #1b1b1b; }
  header { display: flex; justify-content: space-between; align-items: flex-start; gap: 10mm;
           padding-bottom: 4mm; border-bottom: 2px solid ${color}; margin-bottom: 5mm; }
  header img { max-height: 16mm; max-width: 55mm; display: block; margin-bottom: 2mm; }
  .doc { text-align: right; }
  .doc h1 { margin: 0; font-size: 16pt; color: ${color}; }
  .doc .no { font-size: 10pt; font-weight: 700; margin-top: 1mm; }
  .meta { display: flex; gap: 10mm; margin-bottom: 4mm; }
  .label { font-size: 7pt; text-transform: uppercase; letter-spacing: .06em; color: #666; }
  h2 { font-size: 12pt; margin: 0 0 3mm; }
  table { width: 100%; border-collapse: collapse; }
  table.items th { text-align: left; font-size: 7pt; color: #555; border-bottom: 1px solid #999; padding: 1.2mm; }
  table.items td { padding: 1.4mm 1.2mm; border-bottom: 0.5px solid #e2e2e2; vertical-align: top; }
  table.items tr { page-break-inside: avoid; }
  tr.sec td { font-weight: 700; font-size: 9.5pt; padding-top: 4mm; border-bottom: 1px solid ${color}; }
  tr.subtotal td { font-weight: 700; border-bottom: none; }
  .num { text-align: right; white-space: nowrap; }
  table.items th.num { text-align: right; }
  .n { color: #777; width: 10mm; }
  .code { color: #777; font-size: 7.5pt; }
  .desc { color: #444; font-size: 7.5pt; margin-top: .5mm; }
  .totals { width: 100mm; margin: 5mm 0 0 auto; page-break-inside: avoid; }
  .totals td { padding: .9mm 1.2mm; }
  .totals .strong td { font-weight: 700; border-top: 0.5px solid #bbb; }
  .totals .gross td { border-top: 1.5px solid ${color}; font-size: 10.5pt; font-weight: 700; }
  .notes { margin-top: 6mm; page-break-inside: avoid; }
  .draft { position: fixed; top: 40%; left: 0; right: 0; text-align: center; font-size: 64pt; font-weight: 700;
           color: rgba(200, 0, 0, .10); transform: rotate(-30deg); }
</style></head>
<body>
${r.status === 'draft' ? '<div class="draft">TERVEZET</div>' : ''}
<header>
  <div>
    ${company.logoDataUri?.startsWith('data:image/') ? `<img src="${esc(company.logoDataUri)}" alt="">` : ''}
    <strong>${esc(company.name)}</strong><br>${esc(company.addressLine)}
    ${company.taxNumber ? `<br>Adószám: ${esc(company.taxNumber)}` : ''}
    ${company.contactLine ? `<br>${esc(company.contactLine)}` : ''}
  </div>
  <div class="doc">
    <h1>${internal ? 'Belső költségvetés' : 'Költségvetés'}</h1>
    <div class="no">${esc(e.estimateNo)}</div>
    <div>${r.revisionNo}. változat · ${esc(STATUS[r.status] ?? r.status)}</div>
  </div>
</header>
<div class="meta">
  ${e.customer ? `<div><div class="label">Megrendelő</div>${esc(e.customer.name)}</div>` : ''}
  ${e.project ? `<div><div class="label">Projekt</div>${esc(e.project.projectNo)} ${esc(e.project.name)}</div>` : ''}
  <div><div class="label">Kelt</div>${formatDate((r.finalizedAt ?? r.calculatedAt).slice(0, 10))}</div>
</div>
<h2>${esc(e.name)}</h2>
<table class="items"><thead><tr>${head}</tr></thead>${body}</table>
${summary}
${r.notes ? `<div class="notes"><div class="label">Megjegyzések</div>${escMultiline(r.notes)}</div>` : ''}
${internal ? '' : '<div class="notes">Az árak nettó árak; az ÁFA a fenti kulccsal kerül felszámításra.</div>'}
</body></html>`;
}

/** The Excel workbook: items with their cost breakdown, then material and labor totals. */
export function estimateWorkbook(e: CostEstimate): Sheet[] {
  const r = e.revision;
  const internal = e.internal && r.totals !== null;
  const n = (v: string | null, style: 'money' | 'moneyBold' | 'quantity' = 'money'): Cell =>
    v === null ? null : { number: v, style };
  const h = (text: string): Cell => ({ text, style: 'header' });

  const header: Cell[] = internal
    ? [
        h('Sorszám'),
        h('Kód'),
        h('Megnevezés'),
        h('Mennyiség'),
        h('Egység'),
        h('Anyag/egys.'),
        h('Díj/egys.'),
        h('Gép/egys.'),
        h('Egyéb/egys.'),
        h('Anyag'),
        h('Díj'),
        h('Gép'),
        h('Egyéb'),
        h('Közvetlen költség'),
        h('Munkaóra'),
        h('Eladási ár'),
      ]
    : [
        h('Sorszám'),
        h('Kód'),
        h('Megnevezés'),
        h('Mennyiség'),
        h('Egység'),
        h('Egységár'),
        h('Összeg'),
      ];

  const rows: Cell[][] = [
    [{ text: `${e.estimateNo} ${e.name}`, style: 'title' }],
    [
      `${r.revisionNo}. változat`,
      e.customer?.name ?? '',
      e.project ? `${e.project.projectNo} ${e.project.name}` : '',
    ],
    [],
    header,
  ];
  r.sections.forEach((s, si) => {
    rows.push([
      { text: `${si + 1}.`, style: 'bold' },
      { text: s.code ?? '', style: 'bold' },
      { text: s.name, style: 'bold' },
    ]);
    s.items.forEach((i, ii) => {
      const base: Cell[] = [
        `${si + 1}.${ii + 1}.`,
        i.code ?? '',
        i.name,
        n(i.quantity, 'quantity'),
        i.unitCode,
      ];
      rows.push(
        internal
          ? [
              ...base,
              n(i.unitMaterialCost),
              n(i.unitLaborCost),
              n(i.unitMachineCost),
              n(i.unitAdditionalCost),
              n(i.totalMaterialCost),
              n(i.totalLaborCost),
              n(i.totalMachineCost),
              n(i.totalAdditionalCost),
              n(i.totalCost),
              n(i.laborHours, 'quantity'),
              n(i.sellingTotal),
            ]
          : [...base, n(i.sellingUnitPrice), n(i.sellingTotal)],
      );
    });
    const blanks = internal ? 10 : 3;
    rows.push([
      null,
      null,
      { text: `${s.name} összesen`, style: 'bold' },
      ...Array<Cell>(blanks).fill(null),
      internal ? n(s.subtotal, 'moneyBold') : n(s.sellingTotal, 'moneyBold'),
      ...(internal ? [null, n(s.sellingTotal, 'moneyBold')] : []),
    ]);
  });
  rows.push([]);
  const total = (label: string, value: string | null, bold = false): Cell[] => [
    null,
    null,
    { text: label, style: bold ? 'bold' : 'text' },
    null,
    null,
    n(value, bold ? 'moneyBold' : 'money'),
  ];
  const percent = (v: string) => dec(v).toString();
  const additionTotals = (list: CostEstimate['revision']['additions']) =>
    list.map((a) =>
      total(
        `${a.label}${a.method === 'percent' && a.percent ? ` (${percent(a.percent)}%)` : ''}`,
        a.calculatedAmount,
      ),
    );
  if (internal && r.totals) {
    const t = r.totals;
    rows.push(
      total('Anyagköltség', t.materialCost),
      total('Munkadíj', t.laborCost),
      total('Gépköltség', t.equipmentCost),
      total('Egyéb közvetlen költség', t.otherDirectCost),
      total('Közvetlen költség', t.directCost, true),
      ...additionTotals(r.additions.filter((a) => a.costClass !== 'profit')),
      total('Önköltség', t.totalCost, true),
      ...additionTotals(r.additions.filter((a) => a.costClass === 'profit')),
    );
  }
  rows.push(
    total('Nettó összesen', r.netPrice, true),
    total(`ÁFA (${percent(r.vatRatePercent)}%)`, r.vatAmount),
    total('Bruttó összesen', r.grossPrice, true),
  );

  const sheets: Sheet[] = [
    {
      name: 'Költségvetés',
      widths: internal
        ? [8, 10, 44, 11, 7, 12, 12, 12, 12, 14, 14, 14, 14, 16, 10, 16]
        : [8, 10, 54, 11, 7, 14, 16],
      rows,
    },
  ];

  if (internal) {
    // Material requirements: the same material summed across items (the basis of Phase 4 requirements).
    const materials = new Map<
      string,
      { name: string; unit: string; qty: string[]; cost: string[] }
    >();
    for (const item of r.sections.flatMap((s) => s.items)) {
      for (const m of item.materials) {
        const key = m.materialId ?? `free:${m.name}|${m.unitCode}`;
        const entry = materials.get(key) ?? { name: m.name, unit: m.unitCode, qty: [], cost: [] };
        entry.qty.push(m.requiredQty);
        if (m.totalCost) entry.cost.push(m.totalCost);
        materials.set(key, entry);
      }
    }
    sheets.push({
      name: 'Anyagszükséglet',
      widths: [44, 8, 14, 16],
      rows: [
        [h('Anyag'), h('Egység'), h('Mennyiség'), h('Költség')],
        ...[...materials.values()].map((m): Cell[] => [
          m.name,
          m.unit,
          n(toFixedString(sum(m.qty), 4), 'quantity'),
          n(m.cost.length ? toFixedString(sum(m.cost)) : null),
        ]),
      ],
    });
  }
  return sheets;
}
