import 'server-only';

import {
  loadPublishedCardCoreSnapshot,
  loadVerifiedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';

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

/** Reads each core version's snapshot; the CardManifest loader keeps the settled ones. */
export function createPublishedWorkshopRegistryCardCatalogLoaders(
  sources: PublishedWorkshopRegistryCardCatalogSources,
) {
  const loadEachWith = (load: (coreVersion: string) => Promise<PublishedCardCoreSnapshot>) => (
    (): Promise<readonly PublishedCardCoreSnapshot[]> => runPromise(Effect.forEach(
      sources.coreVersions,
      (coreVersion) => portStep(() => load(coreVersion)),
      { concurrency: 'unbounded' },
    ))
  );
  return Object.freeze({
    loadCardCatalog: loadEachWith(sources.loadSnapshot),
    loadReviewedCardCatalog: loadEachWith(sources.loadReviewedSnapshot),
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
