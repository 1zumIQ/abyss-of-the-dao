import { expect, it } from 'vitest';
import { createCatalogSearchRanker, rankCatalogSearchItems } from '@daoyuan/search/ranking';

it('uses the last item and its source position for duplicate keys across searches', () => {
  const items = [{ key: 'a', value: 1 }, { key: 'z', value: 2 }, { key: 'a', value: 3 }];
  const getKey = (item: typeof items[number]) => item.key;
  const rank = createCatalogSearchRanker(items, getKey);
  const hits = ['a', 'missing', 'z', 'a'].map((key) => ({
    key, provider: 'substring' as const, matchTier: 2 as const, score: 1,
  }));
  expect(rank(hits)).toEqual([items[1], items[2], items[2]]);
  expect(rankCatalogSearchItems(items, hits, getKey)).toEqual([items[1], items[2], items[2]]);
  expect(rank([{ ...hits[0], score: 2 }, hits[2]])).toEqual([items[2], items[1]]);
});
