export type SearchMatchTier = 0 | 1 | 2 | 3 | 4;

export type SearchHit<
  TKey extends string,
  TProvider extends string,
> = Readonly<{
  key: TKey;
  matchTier: SearchMatchTier;
  score: number;
  provider: TProvider;
}>;

export function isSearchMatchTier(value: unknown): value is SearchMatchTier {
  return Number.isInteger(value)
    && typeof value === 'number'
    && value >= 0
    && value <= 4;
}

export function compareSearchRank<
  TKey extends string,
  TProvider extends string,
>(
  left: SearchHit<TKey, TProvider>,
  right: SearchHit<TKey, TProvider>,
): number {
  return left.matchTier - right.matchTier || right.score - left.score;
}
