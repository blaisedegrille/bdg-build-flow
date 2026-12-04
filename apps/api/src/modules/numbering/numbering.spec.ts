import { formatNumber } from './numbering.service.js';

describe('formatNumber', () => {
  it('pads the running number', () => {
    expect(formatNumber('AJ', '2026', 12, 4)).toBe('AJ-2026-0012');
    expect(formatNumber('PR', '2026', 12345, 4)).toBe('PR-2026-12345');
  });
});
