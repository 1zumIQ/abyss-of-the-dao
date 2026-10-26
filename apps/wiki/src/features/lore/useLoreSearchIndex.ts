'use client';

import type { VersionKey } from '@daoyuan/content/versioning';
import { useMemo } from 'react';
import { useCatalogSearch } from '@/shared/search/use-catalog-search';

export function useLoreSearchIndex(
  version: VersionKey,
  expectedEntryIds: readonly number[],
  query: string,
  enabled: boolean,
) {
  const expectedKeys = useMemo(
    () => expectedEntryIds.map((id) => `lore:${id}`),
    [expectedEntryIds],
  );
  return useCatalogSearch({
    identity: { sourceVersion: version, scope: 'lore' },
    expectedKeys,
    query,
    enabled,
  });
}
