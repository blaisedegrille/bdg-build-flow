import { eventPeriodErrors, parseKinds, rangeErrors } from './calendar-rules.js';

describe('calendar rules', () => {
  it('checks the range', () => {
    expect(rangeErrors('2026-12-01', '2026-12-31')).toEqual([]);
    expect(rangeErrors('2026-12-01', '2026-11-30')[0]?.code).toBe('beforeFrom');
    expect(rangeErrors('2026-01-01', '2026-04-03')[0]?.code).toBe('tooLong');
    expect(rangeErrors('2026-01-01', '2026-04-02')).toEqual([]);
    expect(rangeErrors('2026-13-01', '2026-12-01')[0]?.field).toBe('from');
  });

  it('checks event periods by kind', () => {
    expect(eventPeriodErrors('2026-12-07', '2026-12-08', true)).toEqual([]);
    expect(eventPeriodErrors('2026-12-07T08:00', '2026-12-07T09:00', false)).toHaveLength(2);
    expect(
      eventPeriodErrors('2026-12-07T08:00:00+01:00', '2026-12-07T07:30:00+01:00', false)[0]?.code,
    ).toBe('beforeStart');
    expect(eventPeriodErrors('2026-12-07T08:00:00+01:00', '2026-12-07T07:30:00Z', false)).toEqual(
      [],
    );
  });

  it('parses kinds', () => {
    expect(parseKinds(undefined).size).toBe(6);
    expect([...parseKinds('task, event,bogus')]).toEqual(['task', 'event']);
  });
});
