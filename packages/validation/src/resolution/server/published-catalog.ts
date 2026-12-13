import 'server-only';

import {
  loadPublishedCardManifestSnapshot,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/card-data/manifests';
import { CARD_MANIFEST_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import semver from 'semver';

import {
  trustedCardManifestSchemaV1,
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

function projectPublishedCardManifest(
  snapshot: PublishedCardManifestSnapshot,
): TrustedCardManifestV1 {
  const entriesById = new Map(
    snapshot.manifest.entries.map((entry) => [entry.entryId, entry] as const),
  );

  return trustedCardManifestSchemaV1.parse({
    ...(snapshot.manifest.contentVersion === undefined ? {} : { contentVersion: snapshot.manifest.contentVersion }),
    coreVersion: snapshot.manifest.coreVersion,
    cardManifestHash: snapshot.cardManifestHash,
    components: snapshot.manifest.components.map((component) => ({
      id: component.id,
      required: component.required,
      dependencies: component.dependencies,
      conflicts: component.conflicts,
      entries: component.memberEntryIds.map((entryId) => {
        const entry = entriesById.get(entryId);
        if (!entry) {
          throw new TypeError(
            `Published CardManifest member ${entryId} has no entry definition`,
          );
        }
        return {
          entryId: entry.entryId,
          kind: entry.kind,
          defaultEnabled: entry.defaultEnabled,
        };
      }),
    })),
  });
}

type PublishedTrustedCardManifestSources = Readonly<{
  coreVersions: readonly string[];
  loadSnapshot(coreVersion: string): Promise<PublishedCardManifestSnapshot>;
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
  loadSnapshot: loadPublishedCardManifestSnapshot,
});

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
    return trustedCatalogSnapshotDataSchemaV2.parse({
      cardManifests,
      packages: normalizeTrustedPackages(trustedPackages),
    });
  }));
}
