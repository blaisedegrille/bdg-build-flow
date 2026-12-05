import { Pipe, type PipeTransform } from '@angular/core';

/**
 * Decimal values travel as strings ("1234.50") and are never turned into JavaScript numbers
 * for maths (docs/architecture.md 4.1). These helpers only format and parse text.
 */
const DECIMAL = /^(-?)(\d+)(?:\.(\d+))?$/;

/**
 * Hungarian display form: "1234567.5" → "1 234 567,50" (narrow no-break space).
 * `scale` fixes the decimals; with `trim`, trailing zeros go ("12.5000" → "12,5").
 */
export function formatDecimal(value: string | null | undefined, scale = 2, trim = false): string {
  if (value === null || value === undefined || value === '') return '';
  const match = DECIMAL.exec(value.trim());
  if (!match) return value;
  const [, sign, int, frac = ''] = match;
  let fraction = frac.padEnd(scale, '0').slice(0, Math.max(scale, trim ? frac.length : scale));
  if (trim) fraction = fraction.replace(/0+$/, '');
  const grouped = int!.replace(/\B(?=(\d{3})+(?!\d))/g, '\u202f');
  return `${sign}${grouped}${fraction ? `,${fraction}` : ''}`;
}

/** Money with currency: "12 500 Ft" style, always 2 decimals except HUF whole amounts. */
export function formatMoney(value: string | null | undefined, currency = 'HUF'): string {
  if (value === null || value === undefined || value === '') return '';
  const text = formatDecimal(value, 2);
  const shown = currency === 'HUF' ? text.replace(/,00$/, '') : text;
  return `${shown}\u00a0${currency === 'HUF' ? 'Ft' : currency}`;
}

/**
 * Reads what a user typed: spaces and thousands separators go, a decimal comma becomes a
 * point. Returns null if it is not a plain decimal with at most `scale` decimals.
 */
export function parseDecimalInput(text: string, scale = 4): string | null {
  const cleaned = text.replace(/[\s\u00a0\u202f]/g, '').replace(',', '.');
  if (cleaned === '') return null;
  const pattern = new RegExp(`^\\d{1,11}(\\.\\d{1,${scale}})?$`);
  if (!pattern.test(cleaned)) return null;
  // Drop leading zeros but keep "0.5".
  return cleaned.replace(/^0+(?=\d)/, '');
}

/** Editable text for a stored decimal: "12.5000" → "12,5". */
export function decimalToInput(value: string | null | undefined): string {
  return formatDecimal(value, 0, true).replace(/\u202f/g, '');
}

@Pipe({ name: 'bfDecimal' })
export class DecimalPipe implements PipeTransform {
  transform(value: string | null | undefined, scale = 2, trim = false): string {
    return formatDecimal(value, scale, trim);
  }
}

@Pipe({ name: 'bfMoney' })
export class MoneyPipe implements PipeTransform {
  transform(value: string | null | undefined, currency = 'HUF'): string {
    return formatMoney(value, currency);
  }
}
