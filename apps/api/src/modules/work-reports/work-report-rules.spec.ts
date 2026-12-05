import { describe, expect, it } from 'vitest';
import { hoursBetween, isEditable, lineCost } from './work-report-rules.js';

describe('work report rules', () => {
  it('computes hours from times less the break', () => {
    expect(hoursBetween('07:00', '15:30', 30)).toBe('8.00');
    expect(hoursBetween('07:10', '12:00', 0)).toBe('4.83');
    expect(hoursBetween('07:00', '07:20', 30)).toBeNull();
  });

  it('prices hours at the snapshot rate, rounded to fillér', () => {
    expect(lineCost('8.00', '4250.5')).toBe('34004.00');
    expect(lineCost('4.83', '3333.3333')).toBe('16100.00');
    expect(lineCost('0.25', '1234.5678')).toBe('308.64');
  });

  it('lets only drafts and rejected reports be edited', () => {
    expect(isEditable('draft')).toBe(true);
    expect(isEditable('rejected')).toBe(true);
    expect(isEditable('submitted')).toBe(false);
    expect(isEditable('approved')).toBe(false);
  });
});
