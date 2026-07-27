'use client';

import type { VersionKey } from '@daoyuan/catalog/versioning';
import {
  loreSearchIndexCodec,
  loreSearchIndexPath,
} from '@/modules/catalog/client-data/domain';
import { useWikiCatalogData } from '@/modules/catalog/client-data/client';

export function useLoreSearchIndex(
  version: VersionKey,
  generatedAt: string,
  revision: string,
  enabled: boolean,
) {
  return useWikiCatalogData(
    loreSearchIndexPath(version, revision),
    loreSearchIndexCodec,
    { sourceVersion: version, generatedAt, revision },
    enabled,
  );
}
