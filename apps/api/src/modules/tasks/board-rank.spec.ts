import { rankBetween, spreadRanks } from './board-rank.js';

describe('board rank', () => {
  it('finds a rank between neighbours', () => {
    expect(rankBetween(null, null)).toBe('m');
    expect(rankBetween('m', null) > 'm').toBe(true);
    expect(rankBetween(null, 'm') < 'm').toBe(true);
    const r = rankBetween('m', 'n');
    expect(r > 'm' && r < 'n').toBe(true);
    const s = rankBetween('b', 'bb');
    expect(s > 'b' && s < 'bb').toBe(true);
    expect(() => rankBetween('m', 'm')).toThrow(RangeError);
  });

  it('keeps order through many random inserts, never ending in a', () => {
    let seed = 7;
    const random = () => (seed = (seed * 48271) % 2147483647) / 2147483647;
    const ranks: string[] = [];
    for (let n = 0; n < 2000; n++) {
      const at = Math.floor(random() * (ranks.length + 1));
      const rank = rankBetween(ranks[at - 1] ?? null, ranks[at] ?? null);
      ranks.splice(at, 0, rank);
    }
    for (let i = 1; i < ranks.length; i++) expect(ranks[i - 1]! < ranks[i]!).toBe(true);
    expect(ranks.every((r) => !r.endsWith('a'))).toBe(true);
    expect(Math.max(...ranks.map((r) => r.length))).toBeLessThan(40);
  });

  it('inserts repeatedly at the top and bottom', () => {
    let top = 'm';
    let bottom = 'm';
    for (let n = 0; n < 500; n++) {
      const t = rankBetween(null, top);
      expect(t < top).toBe(true);
      top = t;
      const b = rankBetween(bottom, null);
      expect(b > bottom).toBe(true);
      bottom = b;
    }
  });

  it('spreads ranks evenly', () => {
    const ranks = spreadRanks(1000);
    expect(new Set(ranks.map((r) => r.length)).size).toBe(1);
    for (let i = 1; i < ranks.length; i++) expect(ranks[i - 1]! < ranks[i]!).toBe(true);
    expect(ranks.every((r) => !r.endsWith('a') && !r.includes('a'))).toBe(true);
    expect(spreadRanks(0)).toEqual([]);
  });
});
