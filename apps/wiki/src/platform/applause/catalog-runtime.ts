import 'server-only';

import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/content/versioning/policy';
import { wikiCatalogSource } from '@/platform/catalog';
import type { ApplauseCatalogRuntime } from './runtime';

/**
 * Single composition entry for the applause runtime: both the HTTP handlers
 * and the Gallery SSR featured-Top resolver share this catalog policy. The
 * featured Top reads its dataset through the selected catalog source on every
 * render, so no catalog fingerprint keys the runtime services.
 */
export const applauseCatalogRuntime: ApplauseCatalogRuntime = {
  publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  loadFeaturedTopDataset(version: string) {
    return wikiCatalogSource.loadDatasetIndex(version as PublishedVersionKey);
  },
};
