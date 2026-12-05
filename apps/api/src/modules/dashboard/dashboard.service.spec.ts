import { monthBars } from './dashboard.service.js';

describe('monthBars', () => {
  it('scales both series to the largest amount', () => {
    const bars = monthBars([
      { month: '2026-11', revenue: '4000000', expenses: '1000000.5' },
      { month: '2026-12', revenue: '0', expenses: '8000000' },
    ]);
    expect(bars.map((b) => [b.revenueShare, b.expensesShare])).toEqual([
      [50, 13],
      [0, 100],
    ]);
    expect(bars[0]?.expenses).toBe('1000000.50');
  });

  it('draws nothing when everything is zero', () => {
    expect(monthBars([{ month: '2026-12', revenue: '0', expenses: '0' }])[0]).toMatchObject({
      revenueShare: 0,
      expensesShare: 0,
    });
  });
});
