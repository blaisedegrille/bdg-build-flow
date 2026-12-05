import { esc, escMultiline, formatDate, formatDecimal } from './html.js';

describe('PDF html helpers', () => {
  it('escapes markup', () => {
    expect(esc(`<img src=x onerror="a('b')">&`)).toBe(
      '&lt;img src=x onerror=&quot;a(&#39;b&#39;)&quot;&gt;&amp;',
    );
    expect(esc(null)).toBe('');
    expect(escMultiline('a<b\nc')).toBe('a&lt;b<br>c');
  });

  it('formats decimals the Hungarian way without floats', () => {
    expect(formatDecimal('1234567.5')).toBe('1\u202f234\u202f567,50');
    expect(formatDecimal('99999999999999.99')).toBe('99\u202f999\u202f999\u202f999\u202f999,99');
    expect(formatDecimal('-12.3456', 2)).toBe('-12,34');
    expect(formatDecimal('12.5000', 0, true)).toBe('12,5');
    expect(formatDecimal('3.0000', 0, true)).toBe('3');
    expect(formatDecimal('not a number')).toBe('not a number');
  });

  it('formats dates', () => {
    expect(formatDate('2026-12-05')).toBe('2026. 12. 05.');
    expect(formatDate(null)).toBe('');
  });
});
