'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import { useMemo } from 'react';
import { useCatalogSearch } from '@/modules/catalog/search/client/use-catalog-search';

export function useLoreSearchIndex(
  version: VersionKey,
  generatedAt: string,
  expectedEntryIds: readonly number[],
  query: string,
  enabled: boolean,
) {
  const expectedKeys = useMemo(
    () => expectedEntryIds.map((id) => `lore:${id}`),
    [expectedEntryIds],
  );
  return useCatalogSearch({
    identity: { sourceVersion: version, generatedAt, scope: 'lore' },
    expectedKeys,
    query,
    enabled,
  });
}
