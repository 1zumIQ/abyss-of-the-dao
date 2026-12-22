import {
  APPLAUSE_RANKING_DIMENSIONS,
  isNonNegativeSafeInteger,
  type ApplauseCounts,
  type ApplauseRankingDimension,
} from './contracts';

export const APPLAUSE_BADGE_TIERS = [
  'rank-1',
  'rank-2',
  'rank-3',
  'rank-4',
  'rank-5',
  'rank-6',
  'rank-7',
  'rank-10',
  'rank-100',
  'rank-100-plus',
] as const;

export type ApplauseBadgeTier = (typeof APPLAUSE_BADGE_TIERS)[number];

export type ApplauseRankedCount = Readonly<{
  count: number;
  rank?: number;
  badgeTier?: ApplauseBadgeTier;
}>;

export type ApplauseRankings = Readonly<Record<
  ApplauseRankingDimension,
  ReadonlyMap<number, ApplauseRankedCount>
>>;

/** The larger count of each dimension: a count never decreases within its period. */
export function maxApplauseCounts(left: ApplauseCounts, right: ApplauseCounts): Readonly<ApplauseCounts> {
  return Object.freeze(Object.fromEntries(APPLAUSE_RANKING_DIMENSIONS.map((dimension) => [
    dimension,
    Math.max(left[dimension], right[dimension]),
  ])) as ApplauseCounts);
}

export function getApplauseBadgeTier(rank: number): ApplauseBadgeTier {
  if (!Number.isSafeInteger(rank) || rank < 1) {
    throw new RangeError('Applause rank must be a positive safe integer');
  }
  if (rank <= 7) return `rank-${rank}` as ApplauseBadgeTier;
  if (rank <= 10) return 'rank-10';
  if (rank <= 100) return 'rank-100';
  return 'rank-100-plus';
}

export function rankApplauseDimension(
  counts: ReadonlyMap<number, number>,
): ReadonlyMap<number, ApplauseRankedCount> {
  return rankCounts(counts, (count) => count);
}

/** Ranks one count of each character, read in place instead of copied into a map per dimension. */
function rankCounts<Value>(
  values: ReadonlyMap<number, Value>,
  countOf: (value: Value) => number,
): ReadonlyMap<number, ApplauseRankedCount> {
  const frequencyByCount = new Map<number, number>();
  for (const [characterId, value] of values) {
    const count = countOf(value);
    if (!Number.isSafeInteger(characterId) || characterId <= 0) {
      throw new RangeError('Applause character ID must be a positive safe integer');
    }
    if (!isNonNegativeSafeInteger(count)) {
      throw new RangeError('Applause count must be a non-negative safe integer');
    }
    if (count > 0) frequencyByCount.set(count, (frequencyByCount.get(count) ?? 0) + 1);
  }

  const rankByCount = new Map<number, number>();
  let occupied = 0;
  for (const count of [...frequencyByCount.keys()].sort((left, right) => right - left)) {
    rankByCount.set(count, occupied + 1);
    occupied += frequencyByCount.get(count)!;
  }

  const rankings = new Map<number, ApplauseRankedCount>();
  for (const [characterId, value] of values) {
    const count = countOf(value);
    const rank = rankByCount.get(count);
    rankings.set(characterId, Object.freeze(rank === undefined
      ? { count }
      : { count, rank, badgeTier: getApplauseBadgeTier(rank) }));
  }
  return rankings;
}

export function rankApplauseCounts(
  counts: ReadonlyMap<number, ApplauseCounts>,
): ApplauseRankings {
  return Object.freeze(Object.fromEntries(APPLAUSE_RANKING_DIMENSIONS.map((dimension) => [
    dimension,
    rankCounts(counts, (characterCounts) => characterCounts[dimension]),
  ])) as Record<ApplauseRankingDimension, ReadonlyMap<number, ApplauseRankedCount>>);
}
