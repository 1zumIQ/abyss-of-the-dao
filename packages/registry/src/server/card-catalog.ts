import 'server-only';

import {
  loadPublishedCardManifestReviewedSnapshot,
  loadPublishedCardManifestSnapshot,
  type PublishedCardManifestReviewedSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

export type WorkshopRegistryCardCatalogLoader = () => Promise<
  readonly PublishedCardManifestSnapshot[]
>;

type PublishedWorkshopRegistryCardCatalogSources = Readonly<{
  coreVersions: readonly string[];
  loadSnapshot(coreVersion: string): Promise<PublishedCardManifestSnapshot>;
  loadReviewedSnapshot(
    coreVersion: string,
  ): Promise<PublishedCardManifestReviewedSnapshot>;
}>;

/** Keeps the strict and deferred-integrity paths independently lazy. */
export function createPublishedWorkshopRegistryCardCatalogLoaders(
  sources: PublishedWorkshopRegistryCardCatalogSources,
) {
  let fullCatalog: Promise<readonly PublishedCardManifestSnapshot[]> | undefined;
  let reviewedCatalog: Promise<
    readonly PublishedCardManifestReviewedSnapshot[]
  > | undefined;

  return Object.freeze({
    loadCardCatalog: (): Promise<readonly PublishedCardManifestSnapshot[]> => {
      fullCatalog ??= Promise.all(
        sources.coreVersions.map((coreVersion) => sources.loadSnapshot(coreVersion)),
      );
      return fullCatalog;
    },
    loadReviewedCardCatalog: (): Promise<
      readonly PublishedCardManifestReviewedSnapshot[]
    > => {
      reviewedCatalog ??= Promise.all(
        sources.coreVersions.map((coreVersion) => (
          sources.loadReviewedSnapshot(coreVersion)
        )),
      );
      return reviewedCatalog;
    },
  });
}

const publishedCatalogLoaders = createPublishedWorkshopRegistryCardCatalogLoaders({
  coreVersions: CARD_MANIFEST_CORE_VERSIONS,
  loadSnapshot: loadPublishedCardManifestSnapshot,
  loadReviewedSnapshot: loadPublishedCardManifestReviewedSnapshot,
});

/** Loads the reviewed, Git-owned CardManifest catalog without database fallbacks. */
export const loadPublishedWorkshopRegistryCardCatalog: WorkshopRegistryCardCatalogLoader = (
  publishedCatalogLoaders.loadCardCatalog
);

/**
 * Loads schema-reviewed envelopes for maintenance, which joins them with the
 * fixed Registry Index before deciding whether a complete graph proof exists.
 */
export const loadPublishedWorkshopRegistryReviewedCardCatalog = (
  (): Promise<readonly PublishedCardManifestReviewedSnapshot[]> => (
    publishedCatalogLoaders.loadReviewedCardCatalog()
  )
);
