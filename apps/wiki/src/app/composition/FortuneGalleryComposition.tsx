'use client';

import type { FortuneRecord } from '@daoyuan/catalog/fortune/domain';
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
  fortunes: readonly FortuneRecord[],
  query: string,
) => filterBySearchText(
  fortunes,
  normalizeSearchQuery(query),
  (fortune) => buildSearchText([fortune.name, fortune.description, fortune.categoryLabel]),
);

export function FortuneGalleryComposition() {
  return <FortuneGallery searchFortunes={searchFortunes} />;
}
