import 'server-only';

import {
  loadPublishedCardManifestSnapshot,
  publishedCardCoreVersions,
  type PublishedCardManifestSnapshot,
} from '@daoyuan/catalog-data/workshop-card-manifests';
import semver from 'semver';

import {
  compareBinaryText,
  trustedCardManifestSchemaV1,
  trustedCatalogSnapshotDataSchemaV1,
  type TrustedCardManifestV1,
  type TrustedPackageV1,
} from '@/modules/resolution/domain';

import {
  createWorkshopValidationCatalogPort,
  type WorkshopValidationCatalogPort,
} from './catalog';

export type WorkshopTrustedPackageCatalogLoader<Transaction> = (
  transaction: Transaction,
) => Promise<readonly TrustedPackageV1[]>;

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

const publishedCardManifests = Promise.all(
  publishedCardCoreVersions.map(async (coreVersion) => (
    projectPublishedCardManifest(
      await loadPublishedCardManifestSnapshot(coreVersion),
    )
  )),
);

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
 * Composes reviewed, Git-owned CardManifests with the transaction-local release
 * registry. Array order is canonicalized before hashing so database query plans
 * cannot change ValidationSnapshot identity.
 */
export function createPublishedWorkshopValidationCatalogPort<Transaction>(
  loadPackages: WorkshopTrustedPackageCatalogLoader<Transaction> = async () => [],
): WorkshopValidationCatalogPort<Transaction> {
  return createWorkshopValidationCatalogPort(async (transaction) => (
    trustedCatalogSnapshotDataSchemaV1.parse({
      cardManifests: await publishedCardManifests,
      packages: normalizeTrustedPackages(await loadPackages(transaction)),
    })
  ));
}
