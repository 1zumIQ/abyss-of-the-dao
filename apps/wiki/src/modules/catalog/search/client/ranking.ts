'use client';

import { compareSearchRank, type SearchHit } from '@daoyuan/search/ranking';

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
      || left.key.localeCompare(right.key, 'en')
    ))
    .map((hit) => itemByKey.get(hit.key))
    .filter((item): item is T => item !== undefined);
}
