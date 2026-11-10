import 'server-only';

import { CATALOG_DATASET_FINGERPRINT } from '@daoyuan/data/server';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/content/versioning/policy';
import { wikiCatalogSource } from '@/platform/catalog';
import type { ApplauseCatalogRuntime } from './runtime';

/**
 * Single composition entry for the applause runtime: both the HTTP handlers
 * and the Gallery SSR featured-Top resolver share this catalog policy.
 */
export const applauseCatalogRuntime: ApplauseCatalogRuntime = {
  publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  featuredTopDatasetFingerprint: CATALOG_DATASET_FINGERPRINT,
  loadFeaturedTopDataset(version: string) {
    return wikiCatalogSource.loadDatasetIndex(version as PublishedVersionKey);
  },
};
