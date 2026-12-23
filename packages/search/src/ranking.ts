export type SearchMatchTier = 0 | 1 | 2 | 3 | 4;

/** How a document matched, best first. Hits of both engines are fused by tier, so both use this table. */
export const CATALOG_SEARCH_MATCH_TIER = Object.freeze({
  titleExact: 0,
  important: 1,
  pinyin: 2,
  content: 3,
  pinyinInitials: 4,
} as const satisfies Record<string, SearchMatchTier>);

/** The engine that answered: the native index, or the document set searched as text. */
export type CatalogSearchEngine = 'orama' | 'substring';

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

type CatalogHits = readonly SearchHit<string, CatalogSearchEngine>[];

export function createCatalogSearchRanker<T>(items: readonly T[], getKey: (item: T) => string) {
  const byKey = new Map<string, { item: T; order: number }>();
  items.forEach((item, order) => byKey.set(getKey(item), { item, order }));

  return (hits: CatalogHits): T[] => [...hits]
    .sort((left, right) => (
      compareSearchRank(left, right)
      || (byKey.get(left.key)?.order ?? Number.MAX_SAFE_INTEGER)
        - (byKey.get(right.key)?.order ?? Number.MAX_SAFE_INTEGER)
      || EN_COLLATOR.compare(left.key, right.key)
    ))
    .map((hit) => byKey.get(hit.key)?.item)
    .filter((item): item is T => item !== undefined);
}

export function rankCatalogSearchItems<T>(
  items: readonly T[],
  hits: CatalogHits,
  getKey: (item: T) => string,
): T[] {
  return createCatalogSearchRanker(items, getKey)(hits);
}
