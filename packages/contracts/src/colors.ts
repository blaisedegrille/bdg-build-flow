export type ThemePreferenceKey = 'light' | 'dark' | 'system';

export const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;

function channel(value: number): number {
  const c = value / 255;
  return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
}

/** WCAG relative luminance of a `#rrggbb` colour. */
export function relativeLuminance(hex: string): number {
  if (!HEX_COLOR.test(hex)) throw new Error(`Not a #rrggbb colour: ${hex}`);
  const n = Number.parseInt(hex.slice(1), 16);
  return (
    0.2126 * channel((n >> 16) & 255) + 0.7152 * channel((n >> 8) & 255) + 0.0722 * channel(n & 255)
  );
}

/** WCAG contrast ratio between two colours, 1 to 21. */
export function contrastRatio(a: string, b: string): number {
  const [hi, lo] = [relativeLuminance(a), relativeLuminance(b)].sort((x, y) => y - x) as [
    number,
    number,
  ];
  return (hi + 0.05) / (lo + 0.05);
}

/** Text colour (white or near-black) that reads best on `background`. */
export function readableOn(background: string): '#ffffff' | '#1a1c1e' {
  return contrastRatio(background, '#ffffff') >= contrastRatio(background, '#1a1c1e')
    ? '#ffffff'
    : '#1a1c1e';
}

/** WCAG AA for normal text. Brand colours are used behind button labels. */
export const MIN_BRAND_CONTRAST = 4.5;
