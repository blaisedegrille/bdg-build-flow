/** Helpers for server-side HTML templates (PDFs). */

const ESCAPES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for HTML content and attribute values. Null and undefined become ''. */
export function esc(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return '';
  return String(value).replace(/[&<>"']/g, (c) => ESCAPES[c]!);
}

/** Escaped text with line breaks kept. */
export function escMultiline(value: string | null | undefined): string {
  return esc(value).replace(/\r?\n/g, '<br>');
}

const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Hungarian number format from a decimal string, without floating point:
 * "1234567.5" → "1 234 567,50" (narrow no-break space as thousands separator).
 * `scale` fixes the decimals; `trim` drops trailing zeros (quantities: "12,5").
 */
export function formatDecimal(value: string, scale = 2, trim = false): string {
  const match = DECIMAL.exec(value.trim());
  if (!match) return value;
  const [, sign, int, frac = ''] = match;
  let fraction = frac.padEnd(scale, '0').slice(0, Math.max(scale, trim ? frac.length : scale));
  if (trim) fraction = fraction.replace(/0+$/, '');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${sign}${grouped}${fraction ? `,${fraction}` : ''}`;
}

/** "2026-12-05" → "2026. 12. 05." */
export function formatDate(value: string | null | undefined): string {
  if (!value) return '';
  const [y, m, d] = value.slice(0, 10).split('-');
  return `${y}. ${m}. ${d}.`;
}
