'use client';

import { useMemo } from 'react';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import type { PublicPackageListItemV1 } from '@daoyuan/registry/domain/contracts';
import {
  orderDirectoryItems,
  type PublicDirectorySort,
} from '@daoyuan/registry/domain/directory-sort';

/**
 * One owner determines directory order. Before hydration the seed is unavailable and Registry ordering matches
 * SSR; afterward use the document's stable random seed.
 */
export function useDirectorySortedItems<Item extends PublicPackageListItemV1>(
  items: readonly Item[],
  sort: PublicDirectorySort,
  counts: ReadonlyMap<string, number> | null,
): readonly Item[] {
  const seed = useDocumentShuffleSeed();
  // Only a changed order should make the masonry repack its lanes.
  const downloadCounts = sort === 'downloads' ? counts : null;

  return useMemo(
    () => orderDirectoryItems(items, sort, { seed, downloadCounts }),
    [downloadCounts, items, seed, sort],
  );
}

/**
 * Server markup and its hydration show Registry order whatever sort the address names; the visit's own order
 * replaces it right after.
 */
export function useProvisionalDirectoryOrder(): boolean {
  return useDocumentShuffleSeed() === null;
}
