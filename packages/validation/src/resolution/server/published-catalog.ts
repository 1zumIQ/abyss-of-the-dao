import 'server-only';

import {
  loadPublishedCardCoreSnapshot,
  type PublishedCardCoreSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import semver from 'semver';

import {
  trustedCardManifestOfCore,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV2,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import { compareBinaryText } from '@daoyuan/domain/resolution/graph';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import type { WorkshopTrustedPackageCatalogReadPort } from './trusted-package-catalog';

/**
 * One exact card as the resolver reads it: a single core that owns every
 * built-in entry. The hash stays the one of the manifest as published.
 */
function projectPublishedCardManifest(
  snapshot: PublishedCardCoreSnapshot,
): TrustedCardManifestV1 {
  const { card } = snapshot;
  return trustedCardManifestOfCore({
    coreVersion: card.coreVersion,
    cardManifestHash: snapshot.cardManifestHash,
    ...(card.contentVersion === undefined ? {} : { contentVersion: card.contentVersion }),
    entries: card.entries.map(({ entryId, kind, defaultEnabled }) => ({ entryId, kind, defaultEnabled })),
  });
}

type PublishedTrustedCardManifestSources = Readonly<{
  coreVersions: readonly string[];
  loadSnapshot(coreVersion: string): Promise<PublishedCardCoreSnapshot>;
}>;

/**
 * Loads the Git-owned CardManifests on first use and keeps a successful
 * projection. A rejected load is dropped so the next request retries instead
 * of failing for the rest of the isolate's lifetime.
 */
export function createPublishedTrustedCardManifestLoader(
  sources: PublishedTrustedCardManifestSources,
): () => Promise<readonly TrustedCardManifestV1[]> {
  let cardManifests: Promise<readonly TrustedCardManifestV1[]> | undefined;

  return () => {
    cardManifests ??= runPromise(Effect.forEach(
      sources.coreVersions,
      (coreVersion) => portStep(() => sources.loadSnapshot(coreVersion)).pipe(Effect.map(projectPublishedCardManifest)),
      { concurrency: 'unbounded' },
    ).pipe(
      Effect.map(cards => trustedCatalogSnapshotDataSchemaV2.shape.cardManifests.parse(cards)),
      Effect.catchDefect(Effect.fail),
      Effect.tapError(() => Effect.sync(() => {
        cardManifests = undefined;
      })),
    ));
    return cardManifests;
  };
}

const loadPublishedCardManifests = createPublishedTrustedCardManifestLoader({
  coreVersions: CARD_MANIFEST_CORE_VERSIONS,
  loadSnapshot: loadPublishedCardCoreSnapshot,
});

const packageCatalog = trustedCatalogSnapshotDataSchemaV2.pick({ packages: true });

function normalizeTrustedPackages(
  packages: readonly TrustedPackageV2[],
): readonly TrustedPackageV2[] {
  return [...packages]
    .map((workshopPackage) => ({
      ...workshopPackage,
      releases: [...workshopPackage.releases].sort((left, right) => (
        semver.compare(left.version, right.version)
      )),
    }))
    .sort((left, right) => compareBinaryText(left.id, right.id));
}

/**
 * Shared current-catalog composition for resolver consumers. Git owns the
 * CardManifest side; the supplied transaction owns the release snapshot.
 */
export function createPublishedWorkshopTrustedCatalogLoader<Transaction>(
  packages: WorkshopTrustedPackageCatalogReadPort<Transaction>,
): (transaction: Transaction) => Promise<TrustedCatalogSnapshotDataV2> {
  return (transaction) => runPromise(Effect.gen(function* () {
    const cardManifests = yield* portStep(loadPublishedCardManifests);
    const trustedPackages = yield* portStep(() => packages.loadTrustedPackages(transaction));
    return {
      cardManifests: [...cardManifests],
      ...packageCatalog.parse({ packages: normalizeTrustedPackages(trustedPackages) }),
    };
  }));
}
