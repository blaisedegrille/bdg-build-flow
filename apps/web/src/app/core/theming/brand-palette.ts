import { HEX_COLOR, readableOn } from '@buildflow/contracts';

/** Mixes two `#rrggbb` colours in sRGB: `t` = share of `b` (0…1). */
export function mixHex(a: string, b: string, t: number): string {
  const pa = Number.parseInt(a.slice(1), 16);
  const pb = Number.parseInt(b.slice(1), 16);
  const ch = (shift: number): number =>
    Math.round(((pa >> shift) & 255) * (1 - t) + ((pb >> shift) & 255) * t);
  return `#${[16, 8, 0].map((s) => ch(s).toString(16).padStart(2, '0')).join('')}`;
}

const WHITE = '#ffffff';
const BLACK = '#000000';

/**
 * Material 3 colour tokens derived from the company's brand colours, for light and dark
 * mode (`light-dark()`). Not a full M3 tonal palette, but every pair keeps readable
 * contrast because the "on" colours are chosen by contrast ratio.
 */
export function brandTokens(
  primary: string,
  secondary: string | null,
  accent: string | null,
): Record<string, string> {
  if (!HEX_COLOR.test(primary)) return {};
  const tokens: Record<string, string> = {};
  const pair = (name: string, light: string, dark: string): void => {
    tokens[`--mat-sys-${name}`] = `light-dark(${light}, ${dark})`;
  };

  const primaryDark = mixHex(primary, WHITE, 0.45);
  pair('primary', primary, primaryDark);
  pair('on-primary', readableOn(primary), readableOn(primaryDark));
  const containerLight = mixHex(primary, WHITE, 0.85);
  const containerDark = mixHex(primary, BLACK, 0.55);
  pair('primary-container', containerLight, containerDark);
  pair('on-primary-container', mixHex(primary, BLACK, 0.6), mixHex(primary, WHITE, 0.85));
  pair('inverse-primary', primaryDark, primary);
  pair('surface-tint', primary, primaryDark);

  const second = secondary && HEX_COLOR.test(secondary) ? secondary : primary;
  const secondContainerLight = mixHex(second, WHITE, 0.82);
  const secondContainerDark = mixHex(second, BLACK, 0.6);
  pair('secondary-container', secondContainerLight, secondContainerDark);
  pair('on-secondary-container', readableOn(secondContainerLight), readableOn(secondContainerDark));

  if (accent && HEX_COLOR.test(accent)) {
    const accentDark = mixHex(accent, WHITE, 0.35);
    pair('tertiary', accent, accentDark);
    pair('on-tertiary', readableOn(accent), readableOn(accentDark));
    const accentContainerLight = mixHex(accent, WHITE, 0.8);
    const accentContainerDark = mixHex(accent, BLACK, 0.55);
    pair('tertiary-container', accentContainerLight, accentContainerDark);
    pair(
      'on-tertiary-container',
      readableOn(accentContainerLight),
      readableOn(accentContainerDark),
    );
  }
  return tokens;
}
