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

export function compareSearchRank<
  TKey extends string,
  TProvider extends string,
>(
  left: SearchHit<TKey, TProvider>,
  right: SearchHit<TKey, TProvider>,
): number {
  return left.matchTier - right.matchTier || right.score - left.score;
}


/** `localeCompare(…, 'en')` as one collator instead of one per comparison. */
const EN_COLLATOR = new Intl.Collator('en');

export function rankCatalogSearchItems<T>(
  items: readonly T[],
  hits: readonly SearchHit<string, 'orama' | 'substring'>[],
  getKey: (item: T) => string,
): T[] {
  const itemByKey = new Map(items.map((item) => [getKey(item), item]));
  const sourceOrder = new Map(items.map((item, index) => [getKey(item), index]));

  return [...hits]
    .sort((left, right) => (
      compareSearchRank(left, right)
      || (sourceOrder.get(left.key) ?? Number.MAX_SAFE_INTEGER)
        - (sourceOrder.get(right.key) ?? Number.MAX_SAFE_INTEGER)
      || EN_COLLATOR.compare(left.key, right.key)
    ))
    .map((hit) => itemByKey.get(hit.key))
    .filter((item): item is T => item !== undefined);
}
