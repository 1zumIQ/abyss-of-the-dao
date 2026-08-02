import 'server-only';

import {
  createApplauseHandlers,
  getApplauseRuntimeServices,
  applauseMethodNotAllowed,
} from '@/modules/catalog/applause/server';
import {
  CATALOG_DATASET_FINGERPRINT,
  loadDatasetIndex,
} from '@daoyuan/catalog-data/server';
import {
  PUBLISHED_VERSION_KEYS,
  type PublishedVersionKey,
} from '@daoyuan/catalog/versioning/policy';

const catalogRuntime = {
  publishedVersionKeys: PUBLISHED_VERSION_KEYS,
  featuredTopDatasetFingerprint: CATALOG_DATASET_FINGERPRINT,
  loadFeaturedTopDataset(version: string) {
    return loadDatasetIndex(version as PublishedVersionKey);
  },
};

export const applauseHandlers = createApplauseHandlers({
  getRuntimeServices: () => getApplauseRuntimeServices(catalogRuntime),
});

export { applauseMethodNotAllowed };
