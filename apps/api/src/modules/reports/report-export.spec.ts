import type { ReportResult } from '@buildflow/contracts';
import { reportCsv, reportXlsx } from './report-export.js';
import { REPORTS } from './report-definitions.js';
import { canRun, totalOf } from './reports.service.js';

const result: ReportResult = {
  info: {
    key: 'receivables',
    group: 'finance',
    title: 'Kintlévőségek',
    description: '',
    filters: [],
  },
  columns: [
    { key: 'customer', label: 'Ügyfél', type: 'text' },
    { key: 'outstanding', label: 'Hátralék', type: 'money', total: true },
  ],
  rows: [
    { customer: 'Kiss; Péter "Kft"', outstanding: '1200.50' },
    { customer: '=HYPERLINK("x")', outstanding: null },
  ],
  totals: { customer: null, outstanding: '1200.50' },
  from: null,
  to: null,
  truncated: false,
  generatedAt: '2026-12-05T10:00:00.000Z',
};

describe('report export', () => {
  it('writes Hungarian-Excel CSV: BOM, semicolons, decimal commas, quoted and defused text', () => {
    const text = reportCsv(result).toString('utf8');
    expect(text.startsWith('﻿')).toBe(true);
    expect(text.slice(1).split('\r\n')).toEqual([
      'Ügyfél;Hátralék',
      '"Kiss; Péter ""Kft""";1200,50',
      `"'=HYPERLINK(""x"")";`,
      'Összesen;1200,50',
      '',
    ]);
  });

  it('writes an xlsx (a zip)', () => {
    const file = reportXlsx(result);
    expect(file.subarray(0, 2).toString('latin1')).toBe('PK');
  });
});

describe('report rules', () => {
  it('sums money to two decimals and counts exactly', () => {
    expect(totalOf(['0.1', '0.2'], true)).toBe('0.30');
    expect(totalOf(['40', '60'], false)).toBe('100');
    expect(totalOf(['1.25', '2.5'], false)).toBe('3.75');
  });

  it('needs company-wide scope for company-wide reports', () => {
    const monthly = REPORTS.find((r) => r.key === 'monthly-finance')!;
    const user = (scope: 'all' | 'assigned') =>
      ({ permissions: { 'finance.read': scope } }) as never;
    expect(canRun(user('all'), monthly)).toBe(true);
    expect(canRun(user('assigned'), monthly)).toBe(false);
  });

  it('declares unique keys and every summed column as numeric', () => {
    expect(new Set(REPORTS.map((r) => r.key)).size).toBe(REPORTS.length);
    for (const r of REPORTS) {
      for (const c of r.columns(true)) {
        if (c.total) expect(['count', 'quantity', 'hours', 'money']).toContain(c.type);
      }
    }
  });
});
