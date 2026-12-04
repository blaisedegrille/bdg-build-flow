import { describe, expect, it } from 'vitest';
import { contrastRatio, readableOn, relativeLuminance } from './colors.js';

describe('colour contrast', () => {
  it('matches WCAG reference values', () => {
    expect(relativeLuminance('#ffffff')).toBeCloseTo(1);
    expect(relativeLuminance('#000000')).toBeCloseTo(0);
    expect(contrastRatio('#000000', '#ffffff')).toBeCloseTo(21);
    expect(contrastRatio('#777777', '#ffffff')).toBeCloseTo(4.48, 2);
    expect(contrastRatio('#005cbb', '#ffffff')).toBeGreaterThan(4.5);
  });

  it('picks a readable text colour', () => {
    expect(readableOn('#005cbb')).toBe('#ffffff');
    expect(readableOn('#ffd600')).toBe('#1a1c1e');
  });

  it('rejects malformed colours', () => {
    expect(() => relativeLuminance('blue')).toThrow();
  });
});
