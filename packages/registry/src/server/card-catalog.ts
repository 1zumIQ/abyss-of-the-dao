import 'server-only';

import {
  loadPublishedCardCoreSnapshot,
  loadVerifiedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';

export type WorkshopRegistryCardCatalogLoader = () => Promise<
  readonly PublishedCardCoreSnapshot[]
>;

type PublishedWorkshopRegistryCardCatalogSources = Readonly<{
  coreVersions: readonly string[];
  loadSnapshot(coreVersion: string): Promise<PublishedCardCoreSnapshot>;
  loadReviewedSnapshot(
    coreVersion: string,
  ): Promise<PublishedCardCoreSnapshot>;
}>;

/** Keeps the strict and deferred-integrity paths independently lazy. */
export function createPublishedWorkshopRegistryCardCatalogLoaders(
  sources: PublishedWorkshopRegistryCardCatalogSources,
) {
  let fullCatalog: Promise<readonly PublishedCardCoreSnapshot[]> | undefined;
  let reviewedCatalog: Promise<
    readonly PublishedCardCoreSnapshot[]
  > | undefined;

  return Object.freeze({
    loadCardCatalog: (): Promise<readonly PublishedCardCoreSnapshot[]> => {
      fullCatalog ??= Promise.all(
        sources.coreVersions.map((coreVersion) => sources.loadSnapshot(coreVersion)),
      );
      return fullCatalog;
    },
    loadReviewedCardCatalog: (): Promise<
      readonly PublishedCardCoreSnapshot[]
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
  loadSnapshot: loadVerifiedCardCoreSnapshot,
  loadReviewedSnapshot: loadPublishedCardCoreSnapshot,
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
  (): Promise<readonly PublishedCardCoreSnapshot[]> => (
    publishedCatalogLoaders.loadReviewedCardCatalog()
  )
);
