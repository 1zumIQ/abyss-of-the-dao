import { describe, expect, it } from 'vitest';
import {
  getApplauseBadgeTier,
  rankApplauseCounts,
  rankApplauseDimension,
} from './ranking';

describe('applause ranking domain', () => {
  it('uses competition ranks, excludes zero, and retains unknown IDs as competitors', () => {
    const rankings = rankApplauseDimension(new Map([
      [10, 100],
      [20, 100],
      [30, 80],
      [999_999, 70],
      [40, 0],
    ]));

    expect(rankings.get(10)).toEqual({ count: 100, rank: 1, badgeTier: 'rank-1' });
    expect(rankings.get(20)).toEqual({ count: 100, rank: 1, badgeTier: 'rank-1' });
    expect(rankings.get(30)).toEqual({ count: 80, rank: 3, badgeTier: 'rank-3' });
    expect(rankings.get(999_999)).toEqual({ count: 70, rank: 4, badgeTier: 'rank-4' });
    expect(rankings.get(40)).toEqual({ count: 0 });
  });

  it.each([
    [1, 'rank-1'],
    [7, 'rank-7'],
    [8, 'rank-10'],
    [10, 'rank-10'],
    [11, 'rank-100'],
    [100, 'rank-100'],
    [101, 'rank-100-plus'],
  ] as const)('maps rank %i to %s', (rank, badgeTier) => {
    expect(getApplauseBadgeTier(rank)).toBe(badgeTier);
  });

  it('derives all five dimensions from one immutable count snapshot', () => {
    const rankings = rankApplauseCounts(new Map([
      [1, { day: 0, week: 5, month: 10, year: 20, total: 30 }],
      [2, { day: 1, week: 5, month: 9, year: 21, total: 31 }],
    ]));

    expect(rankings.day.get(1)).toEqual({ count: 0 });
    expect(rankings.week.get(2)).toMatchObject({ rank: 1, badgeTier: 'rank-1' });
    expect(rankings.month.get(1)).toMatchObject({ rank: 1 });
    expect(rankings.total.get(2)).toEqual({ count: 31, rank: 1, badgeTier: 'rank-1' });
  });
});
