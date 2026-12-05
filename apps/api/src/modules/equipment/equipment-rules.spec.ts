import { describe, expect, it } from 'vitest';
import { addDays, canMoveService, deriveStatus, nextDue } from './equipment-rules.js';

describe('deriveStatus', () => {
  it('keeps retired and lost items', () => {
    expect(deriveStatus({ current: 'lost', hasOpenAssignment: true, inProgress: [] })).toBe('lost');
    expect(
      deriveStatus({ current: 'retired', hasOpenAssignment: false, inProgress: ['repair'] }),
    ).toBe('retired');
  });

  it('puts assignment first, then repair, then maintenance', () => {
    expect(
      deriveStatus({ current: 'available', hasOpenAssignment: true, inProgress: ['repair'] }),
    ).toBe('assigned');
    expect(
      deriveStatus({
        current: 'assigned',
        hasOpenAssignment: false,
        inProgress: ['maintenance', 'repair'],
      }),
    ).toBe('in_repair');
    expect(
      deriveStatus({ current: 'in_repair', hasOpenAssignment: false, inProgress: ['maintenance'] }),
    ).toBe('in_maintenance');
    expect(
      deriveStatus({ current: 'in_repair', hasOpenAssignment: false, inProgress: ['inspection'] }),
    ).toBe('available');
  });
});

describe('canMoveService', () => {
  it('allows forward moves and keeps final states final', () => {
    expect(canMoveService('open', 'in_progress')).toBe(true);
    expect(canMoveService('open', 'done')).toBe(true);
    expect(canMoveService('in_progress', 'open')).toBe(false);
    expect(canMoveService('done', 'cancelled')).toBe(false);
    expect(canMoveService('done', 'done')).toBe(false);
    expect(canMoveService('open', 'open')).toBe(true);
  });
});

describe('nextDue', () => {
  it('adds the interval to the last service or today', () => {
    expect(addDays('2026-12-20', 30)).toBe('2027-01-19');
    expect(addDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(nextDue(null, '2026-06-01', 180, '2026-12-05')).toBe('2026-11-28');
    expect(nextDue(null, null, 90, '2026-12-05')).toBe('2027-03-05');
    expect(nextDue('2027-01-10', '2026-06-01', 180, '2026-12-05')).toBe('2027-01-10');
    expect(nextDue(null, null, null, '2026-12-05')).toBeNull();
  });
});
