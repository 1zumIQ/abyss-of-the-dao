import 'server-only';

import {
  cardManifestCodec,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import { workshopDymodPackageType } from '@daoyuan/domain/dymod/identity-contracts';
import semver from 'semver';

import type {
  RegistryCardManifestV1,
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import {
  resolvePrePublicationCandidate,
  trustedCardManifestSchemaV1,
  trustedCatalogSnapshotDataSchemaV2,
  type PrePublicationPackageCandidateV1,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution';

type RegistryCardManifestDriftFailureReason =
  | 'catalog_invalid'
  | 'release_incompatible'
  | 'solver_failed';

/**
 * Safe operational error. Package identities and resolver issue payloads stay
 * out of maintenance logs while the reason remains observable.
 */
export class RegistryCardManifestDriftError extends Error {
  readonly code:
    | 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE'
    | 'REGISTRY_CARD_MANIFEST_DRIFT_RECOMPUTATION_FAILED';

  constructor(
    readonly reason: RegistryCardManifestDriftFailureReason,
    options?: ErrorOptions,
  ) {
    super(`Registry CardManifest drift recomputation failed: ${reason}`, options);
    this.name = 'RegistryCardManifestDriftError';
    this.code = reason === 'release_incompatible'
      ? 'REGISTRY_CARD_MANIFEST_DRIFT_INCOMPATIBLE'
      : 'REGISTRY_CARD_MANIFEST_DRIFT_RECOMPUTATION_FAILED';
  }
}

type RegistryCardManifestDriftProofV1 = Readonly<{
  coreVersionCount: number;
  packageCount: number;
  releaseCount: number;
}>;

function packageType(packageId: string): 'dlc' | 'mod' {
  const type = workshopDymodPackageType(packageId);
  if (type === null) throw new TypeError('Registry package namespace is invalid');
  return type;
}

async function projectTrustedCardManifest(
  manifest: RegistryCardManifestV1,
): Promise<TrustedCardManifestV1> {
  const entries = new Map(manifest.entries.map((entry) => [entry.entryId, entry]));
  return trustedCardManifestSchemaV1.parse({
    ...(manifest.contentVersion === undefined ? {} : { contentVersion: manifest.contentVersion }),
    coreVersion: manifest.coreVersion,
    cardManifestHash: await computeCardManifestHash(cardManifestCodec.encode(manifest)),
    components: manifest.components.map((component) => ({
      id: component.id,
      required: component.required,
      dependencies: component.dependencies,
      conflicts: component.conflicts,
      entries: component.memberEntryIds.map((entryId) => {
        const entry = entries.get(entryId);
        if (entry === undefined) {
          throw new TypeError('Registry CardManifest component entry is missing');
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

function projectTrustedPackages(index: RegistryIndex): readonly TrustedPackageV2[] {
  return index.packages.map((pkg): TrustedPackageV2 => {
    const type = pkg.availability === 'available'
      ? pkg.type
      : packageType(pkg.packageId);
    const releases = pkg.availability === 'available'
      ? pkg.releases.filter(release => registryReleaseRuntimeEntryCount(release.counts) > 0)
      : pkg.releases.filter(release => Object.keys(release.dependencies).length > 0);
    return {
      availability: 'available',
      id: pkg.packageId,
      type,
      releases: releases.map((release) => ({
        availability: 'available',
        version: release.version,
        artifactSha256: release.artifact.sha256,
        blobIds: [],
        dependencies: release.dependencies,
        conflicts: release.conflicts,
        // An empty placeholder inventory is entry-content 1.
        contentVersion: 1,
        entries: [],
      })),
    };
  }).filter(pkg => pkg.releases.length > 0);
}

function releaseCandidate(
  pkg: TrustedPackageV2,
  release: TrustedPackageV2['releases'][number],
): PrePublicationPackageCandidateV1 {
  return {
    id: pkg.id,
    type: pkg.type,
    version: release.version,
    dependencies: release.dependencies,
    conflicts: release.conflicts,
    entries: release.entries,
  };
}

/**
 * Re-proves every immutable Registry release against the proposed manifest set
 * with the same deterministic resolver used by the publication acceptance
 * gate. Governance availability is intentionally ignored for this structural
 * proof: yanked or withdrawn history must remain upgradeable and may still be
 * restored later.
 *
 * Registry projections do not carry entry bodies or Blob inventories. Those
 * fields do not participate in dependency/core closure, so the recomputation
 * uses empty placeholders while preserving every exact package version,
 * artifact identity, dependency, and conflict from the verified Index.
 */
export async function recomputeRegistryCardManifestDriftV1(
  targetManifests: readonly RegistryCardManifestV1[],
  currentIndex: RegistryIndex,
): Promise<RegistryCardManifestDriftProofV1> {
  let catalog: ReturnType<typeof trustedCatalogSnapshotDataSchemaV2.parse>;
  try {
    const cardManifests = await Promise.all(
      [...targetManifests]
        .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion))
        .map(projectTrustedCardManifest),
    );
    catalog = trustedCatalogSnapshotDataSchemaV2.parse({
      cardManifests,
      packages: projectTrustedPackages(currentIndex),
    });
  } catch (error) {
    throw new RegistryCardManifestDriftError(
      'catalog_invalid',
      { cause: error },
    );
  }

  let releaseCount = 0;
  try {
    for (const pkg of catalog.packages) {
      for (const release of pkg.releases) {
        releaseCount += 1;
        const result = resolvePrePublicationCandidate(
          releaseCandidate(pkg, release),
          catalog,
        );
        if (!result.resolvable) {
          throw new RegistryCardManifestDriftError('release_incompatible');
        }
      }
    }
  } catch (error) {
    if (error instanceof RegistryCardManifestDriftError) throw error;
    throw new RegistryCardManifestDriftError('solver_failed', { cause: error });
  }

  return Object.freeze({
    coreVersionCount: catalog.cardManifests.length,
    packageCount: catalog.packages.length,
    releaseCount,
  });
}
