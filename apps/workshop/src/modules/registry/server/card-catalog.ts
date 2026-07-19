import 'server-only';

import {
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';

import type { WorkshopRegistryCardCatalogLoader } from './service';

const publishedCardCatalog: Promise<readonly PublishedCardManifestSnapshot[]> = Promise.all(
  publishedCardCoreVersions.map((coreVersion) => (
    loadPublishedCardManifestSnapshot(coreVersion)
  )),
);

/** Loads the reviewed, Git-owned CardManifest catalog without database fallbacks. */
export const loadPublishedWorkshopRegistryCardCatalog: WorkshopRegistryCardCatalogLoader = (
  () => publishedCardCatalog
);
