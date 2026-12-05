import { formatValue } from './activity-labels';

describe('formatValue', () => {
  it('shows empty values as a dash and booleans as words', () => {
    expect(formatValue(null)).toBe('–');
    expect(formatValue('')).toBe('–');
    expect(formatValue(true)).toBe('igen');
  });

  it('shortens long values', () => {
    expect(formatValue(['admin', 'viewer'])).toBe('["admin","viewer"]');
    expect(formatValue('x'.repeat(200))).toHaveLength(80);
  });
});
