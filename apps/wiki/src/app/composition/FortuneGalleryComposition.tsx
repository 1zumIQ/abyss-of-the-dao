'use client';

import type { FortuneSummaryRecord } from '@/modules/catalog/fortune/contracts';
import {
  FortuneGallery,
  type FortuneSearchAdapter,
} from '@/modules/catalog/fortune/ui';
import {
  buildSearchText,
  filterBySearchText,
  normalizeSearchQuery,
} from '@daoyuan/catalog/search';

const searchFortunes: FortuneSearchAdapter = (
  fortunes: readonly FortuneSummaryRecord[],
  query: string,
  descriptions: ReadonlyMap<number, string>,
) => filterBySearchText(
  fortunes,
  normalizeSearchQuery(query),
  (fortune) => buildSearchText([
    fortune.name,
    descriptions.get(fortune.id) ?? '',
    fortune.categoryLabel,
  ]),
);

export function FortuneGalleryComposition() {
  return <FortuneGallery searchFortunes={searchFortunes} />;
}
