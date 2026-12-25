import 'server-only';

import {
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import semver from 'semver';
import * as z from 'zod';

import {
  trustedCardManifestFromDistribution,
  trustedCatalogPackageListSchema,
  trustedCatalogSnapshotDataSchemaV2,
  trustedPackageSchemaV2,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';
import { deepFreeze } from '@daoyuan/schema/deep-freeze';
import { compareBinaryText } from '@daoyuan/schema/text';

/** Keep the full inventory. The pinned Manifest determines each entry's logical owner. */
function projectPublishedCardManifest(
  snapshot: PublishedCardCoreSnapshot,
): TrustedCardManifestV1 {
  const { card } = snapshot;
  return trustedCardManifestFromDistribution(card, snapshot.cardManifestHash);
}

type PublishedTrustedCardManifestSources = Readonly<{
  coreVersions: readonly string[];
  loadSnapshot(coreVersion: string): Promise<PublishedCardCoreSnapshot>;
}>;

/**
 * Loads the Git-owned CardManifests on first use and keeps the parsed
 * projection once it succeeds. A load in flight is not shared: it belongs to
 * the request that started it, and a failed or abandoned one must not fail
 * every later request of the isolate.
 */
export function createPublishedTrustedCardManifestLoader(
  sources: PublishedTrustedCardManifestSources,
): () => Promise<readonly TrustedCardManifestV1[]> {
  let cardManifests: readonly TrustedCardManifestV1[] | undefined;

  return () => (cardManifests !== undefined ? Promise.resolve(cardManifests) : runPromise(Effect.forEach(
    sources.coreVersions,
    (coreVersion) => portStep(() => sources.loadSnapshot(coreVersion)).pipe(Effect.map(projectPublishedCardManifest)),
    { concurrency: 'unbounded' },
  ).pipe(
    Effect.map(cards => trustedCatalogSnapshotDataSchemaV2.shape.cardManifests.parse(cards)),
    Effect.tap((cards) => Effect.sync(() => {
      cardManifests = cards;
    })),
  )));
}

/** The Git-owned CardManifests of this build, loaded and parsed once per isolate. */
export const loadPublishedTrustedCardManifests = createPublishedTrustedCardManifestLoader({
  coreVersions: CARD_MANIFEST_CORE_VERSIONS,
  loadSnapshot: loadPublishedCardCoreSnapshot,
});

/**
 * One package as the catalog lists it: releases in SemVer order, parsed and
 * frozen. The value depends on this package alone, so a reader may keep it
 * while the package's own facts are unchanged.
 */
export function parseTrustedCatalogPackage(workshopPackage: TrustedPackageV2): TrustedPackageV2 {
  return deepFreeze(trustedPackageSchemaV2.parse({
    ...workshopPackage,
    releases: [...workshopPackage.releases].sort((left, right) => (
      semver.compare(left.version, right.version)
    )),
  }));
}

const parsedPackageList = z.object({
  packages: trustedCatalogPackageListSchema(z.custom<TrustedPackageV2>()),
});

/**
 * Orders packages that `parseTrustedCatalogPackage` returned by ID, so database
 * query plans cannot change catalog identity, and applies the list rules.
 */
export function listTrustedCatalogPackages(
  packages: readonly TrustedPackageV2[],
): TrustedPackageV2[] {
  return parsedPackageList.parse({
    packages: [...packages].sort((left, right) => compareBinaryText(left.id, right.id)),
  }).packages;
}
