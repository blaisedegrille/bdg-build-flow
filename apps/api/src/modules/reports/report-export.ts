import type { ReportColumn, ReportResult, ReportRow } from '@buildflow/contracts';
import { type Cell, type CellStyle, writeXlsx } from '../../common/xlsx/xlsx.js';

const NUMERIC: ReadonlySet<ReportColumn['type']> = new Set([
  'count',
  'quantity',
  'hours',
  'money',
  'percent',
]);

const STYLE: Partial<Record<ReportColumn['type'], CellStyle>> = {
  money: 'money',
  quantity: 'quantity',
  hours: 'quantity',
  percent: 'quantity',
};

function periodLine(r: ReportResult): string | null {
  return r.from && r.to ? `Időszak: ${r.from} – ${r.to}` : null;
}

/** One sheet: title, period, header, rows, totals. Numbers stay exact decimals. */
export function reportXlsx(r: ReportResult): Buffer {
  const cell = (c: ReportColumn, v: string | null, bold = false): Cell => {
    if (v === null) return null;
    if (NUMERIC.has(c.type)) {
      const style = bold ? (c.type === 'money' ? 'moneyBold' : 'bold') : STYLE[c.type];
      return style ? { number: v, style } : { number: v };
    }
    return bold ? { text: v, style: 'bold' } : v;
  };
  const rows: Cell[][] = [[{ text: r.info.title, style: 'title' }]];
  const period = periodLine(r);
  if (period) rows.push([period]);
  rows.push([`Készült: ${r.generatedAt.slice(0, 16).replace('T', ' ')} (UTC)`], []);
  rows.push(r.columns.map((c) => ({ text: c.label, style: 'header' as const })));
  for (const row of r.rows) rows.push(r.columns.map((c) => cell(c, row[c.key] ?? null)));
  if (r.totals) {
    rows.push(
      r.columns.map((c, i) =>
        i === 0 && !c.total
          ? { text: 'Összesen', style: 'bold' }
          : cell(c, r.totals![c.key] ?? null, true),
      ),
    );
  }
  if (r.truncated) rows.push([], ['A lista csonkolva: szűkítsd az időszakot.']);
  return writeXlsx([
    {
      name: sheetName(r.info.title),
      widths: r.columns.map((c) => (NUMERIC.has(c.type) ? 16 : c.type === 'date' ? 12 : 28)),
      rows,
    },
  ]);
}

/**
 * Semicolon-separated, UTF-8 with BOM and decimal commas: what Excel expects in Hungary.
 * Text that a spreadsheet would read as a formula is prefixed with an apostrophe.
 */
export function reportCsv(r: ReportResult): Buffer {
  const value = (c: ReportColumn, v: string | null): string => {
    if (v === null) return '';
    if (NUMERIC.has(c.type)) return v.replace('.', ',');
    const safe = /^[=+\-@\t\r]/.test(v) ? `'${v}` : v;
    return /[;"\r\n]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
  };
  const line = (cells: string[]) => cells.join(';');
  const lines = [line(r.columns.map((c) => value({ ...c, type: 'text' }, c.label)))];
  for (const row of r.rows) lines.push(line(r.columns.map((c) => value(c, row[c.key] ?? null))));
  if (r.totals) {
    const totals: ReportRow = r.totals;
    lines.push(
      line(
        r.columns.map((c, i) =>
          i === 0 && !c.total ? 'Összesen' : value(c, totals[c.key] ?? null),
        ),
      ),
    );
  }
  return Buffer.from(`﻿${lines.join('\r\n')}\r\n`, 'utf8');
}

/** Excel's sheet names: at most 31 characters, none of []:*?/\ */
function sheetName(title: string): string {
  return title.replace(/[[\]:*?/\\]/g, ' ').slice(0, 31);
}
