import { MIN_BRAND_CONTRAST, contrastRatio } from '@buildflow/contracts';
import { brandTokens, mixHex } from './brand-palette';

const parts = (value: string): [string, string] => {
  const match = /^light-dark\((#[0-9a-f]{6}), (#[0-9a-f]{6})\)$/.exec(value);
  if (!match) throw new Error(value);
  return [match[1]!, match[2]!];
};

describe('brand palette', () => {
  it('mixes colours', () => {
    expect(mixHex('#000000', '#ffffff', 0.5)).toBe('#808080');
    expect(mixHex('#005cbb', '#ffffff', 0)).toBe('#005cbb');
  });

  it.each(['#005cbb', '#c62828', '#2e7d32', '#ffd600', '#4a148c'])(
    'keeps text readable on %s in light and dark mode',
    (brand) => {
      const t = brandTokens(brand, null, '#ff6f00');
      for (const [bg, fg] of [
        ['--mat-sys-primary', '--mat-sys-on-primary'],
        ['--mat-sys-secondary-container', '--mat-sys-on-secondary-container'],
        ['--mat-sys-tertiary', '--mat-sys-on-tertiary'],
      ] as const) {
        const [bgLight, bgDark] = parts(t[bg]!);
        const [fgLight, fgDark] = parts(t[fg]!);
        expect(contrastRatio(bgLight, fgLight), `${bg} light`).toBeGreaterThanOrEqual(
          MIN_BRAND_CONTRAST,
        );
        expect(contrastRatio(bgDark, fgDark), `${bg} dark`).toBeGreaterThanOrEqual(
          MIN_BRAND_CONTRAST,
        );
      }
    },
  );

  it('ignores malformed colours', () => {
    expect(brandTokens('blue', null, null)).toEqual({});
  });
});
