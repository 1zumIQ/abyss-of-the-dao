'use client';

import { useMemo } from 'react';
import { useDocumentShuffleSeed } from '@daoyuan/ui/use-document-shuffle-seed';

import type { PublicPackageListItemV1 } from '@/modules/registry/domain/contracts';
import {
  orderDirectoryItems,
  type PublicDirectorySort,
} from '@/modules/registry/domain/directory-sort';

/**
 * One owner determines directory order. Before hydration the seed is unavailable and Registry ordering matches
 * SSR; afterward use the document's stable random seed.
 */
export function useDirectorySortedItems<Item extends PublicPackageListItemV1>(
  items: readonly Item[],
  sort: PublicDirectorySort,
  downloadCounts: ReadonlyMap<string, number> | null,
): readonly Item[] {
  const seed = useDocumentShuffleSeed();

  return useMemo(
    () => orderDirectoryItems(items, sort, { seed, downloadCounts }),
    [downloadCounts, items, seed, sort],
  );
}

/**
 * Until the document seed is ready, render a loading state instead of an intermediate order. This decision must
 * be independent of sort choice so hydration matches the sort-neutral ISR shell.
 */
export function useDirectoryOrderPending(): boolean {
  const seed = useDocumentShuffleSeed();

  return seed === null;
}
