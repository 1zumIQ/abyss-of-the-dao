import 'server-only';

import {
  CATALOG_DATASET_FINGERPRINT,
  loadDatasetIndex,
} from '@daoyuan/catalog-data/server';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning/policy';
import type { ApplauseCatalogRuntime } from './runtime';

/**
 * Single composition entry for the applause runtime: both the HTTP handlers
 * and the Gallery SSR featured-Top resolver share this catalog policy.
 */
export const applauseCatalogRuntime: ApplauseCatalogRuntime = {
  publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  featuredTopDatasetFingerprint: CATALOG_DATASET_FINGERPRINT,
  loadFeaturedTopDataset(version: string) {
    return loadDatasetIndex(version as PublishedVersionKey);
  },
};
