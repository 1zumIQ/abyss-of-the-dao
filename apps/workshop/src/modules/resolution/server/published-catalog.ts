import 'server-only';

import {
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import semver from 'semver';

import {
  trustedCardManifestSchemaV1,
  trustedCatalogSnapshotDataSchemaV1,
  type TrustedCardManifestV1,
  type TrustedCatalogSnapshotDataV1,
  type TrustedPackageV1,
} from '@/modules/resolution/domain/contracts';
import { compareBinaryText } from '@/modules/resolution/domain/graph';

import type { WorkshopTrustedPackageCatalogReadPort } from './trusted-package-catalog';

function projectPublishedCardManifest(
  snapshot: PublishedCardManifestSnapshot,
): TrustedCardManifestV1 {
  const entriesById = new Map(
    snapshot.manifest.entries.map((entry) => [entry.entryId, entry] as const),
  );

  return trustedCardManifestSchemaV1.parse({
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
    cardManifests ??= Promise.all(
      sources.coreVersions.map(async (coreVersion) => (
        projectPublishedCardManifest(await sources.loadSnapshot(coreVersion))
      )),
    ).catch((error: unknown) => {
      cardManifests = undefined;
      throw error;
    });
    return cardManifests;
  };
}

const loadPublishedCardManifests = createPublishedTrustedCardManifestLoader({
  coreVersions: publishedCardCoreVersions,
  loadSnapshot: loadPublishedCardManifestSnapshot,
});

function normalizeTrustedPackages(
  packages: readonly TrustedPackageV1[],
): readonly TrustedPackageV1[] {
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
): (transaction: Transaction) => Promise<TrustedCatalogSnapshotDataV1> {
  return async (transaction) => trustedCatalogSnapshotDataSchemaV1.parse({
    cardManifests: await loadPublishedCardManifests(),
    packages: normalizeTrustedPackages(await packages.loadTrustedPackages(transaction)),
  });
}
