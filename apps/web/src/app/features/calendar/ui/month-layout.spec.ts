import { addMonths, layoutWeek, monthWeeks, weekStart } from './month-layout';

describe('month layout', () => {
  it('builds Monday-first weeks covering the month', () => {
    const weeks = monthWeeks('2026-12');
    expect(weeks[0]![0]).toBe('2026-11-30');
    expect(weeks.at(-1)!.at(-1)).toBe('2027-01-03');
    expect(weeks).toHaveLength(5);
    expect(weekStart('2026-12-06')).toBe('2026-11-30');
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
  });

  it('places items in lanes, longest first, clipped to the week', () => {
    const days = monthWeeks('2026-12')[1]!; // 12-07 .. 12-13
    const items = [
      { id: 'a', start: '2026-12-08', end: '2026-12-08' },
      { id: 'b', start: '2026-12-01', end: '2026-12-09' },
      { id: 'c', start: '2026-12-10', end: '2026-12-20' },
      { id: 'd', start: '2026-12-08', end: '2026-12-08' },
      { id: 'x', start: '2026-12-14', end: '2026-12-14' },
    ];
    const { segments, lanes } = layoutWeek(days, items, (i) => i);
    const by = Object.fromEntries(segments.map((s) => [s.item.id, s]));
    expect(by['b']).toMatchObject({ col: 1, span: 3, lane: 0, continuesBefore: true });
    expect(by['a']).toMatchObject({ col: 2, span: 1, lane: 1 });
    expect(by['d']).toMatchObject({ col: 2, lane: 2 });
    expect(by['c']).toMatchObject({ col: 4, span: 4, lane: 0, continuesAfter: true });
    expect(by['x']).toBeUndefined();
    expect(lanes).toBe(3);
  });
});
