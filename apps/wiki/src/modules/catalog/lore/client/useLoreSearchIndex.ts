'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import {
  loreSearchIndexCodec,
  loreSearchIndexPath,
  wikiCatalogDataKeys,
} from '@/modules/catalog/client-data/domain';
import { useWikiCatalogData } from '@/modules/catalog/client-data/client';

export function useLoreSearchIndex(
  version: VersionKey,
  generatedAt: string,
  revision: string,
  enabled: boolean,
) {
  return useWikiCatalogData(
    enabled
      ? wikiCatalogDataKeys.loreSearchIndex(version, revision)
      : null,
    loreSearchIndexPath(version, revision),
    loreSearchIndexCodec,
    { sourceVersion: version, generatedAt, revision },
  );
}
