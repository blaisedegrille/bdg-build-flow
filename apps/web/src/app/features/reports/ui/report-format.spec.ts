import { formatReportValue } from './report-format';

describe('formatReportValue', () => {
  it('formats by column type', () => {
    expect(formatReportValue('date', '2026-03-31')).toBe('2026. 03. 31.');
    expect(formatReportValue('month', '2026-03')).toBe('2026. március');
    expect(formatReportValue('percent', '12.5')).toBe('12,5 %');
    expect(formatReportValue('text', null)).toBe('–');
  });
});
