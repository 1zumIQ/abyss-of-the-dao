import 'server-only';

import {
  cardManifestCodec,
  computeCardManifestHash,
} from '@daoyuan/domain/card-manifest';
import semver from 'semver';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import type {
  RegistryCardManifestV1,
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import {
  resolvePrePublicationCandidate,
  type PrePublicationPackageCandidateV1,
} from '@daoyuan/domain/resolution';
import {
  trustedCardManifestSchemaV1,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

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

const projectTrustedCardManifest = Effect.fn('registry.publication.project-trusted-card-manifest')(function* (
  manifest: RegistryCardManifestV1,
): Effect.fn.Return<TrustedCardManifestV1, unknown> {
  const entries = new Map(manifest.entries.map((entry) => [entry.entryId, entry]));
  return trustedCardManifestSchemaV1.parse({
    ...(manifest.contentVersion === undefined ? {} : { contentVersion: manifest.contentVersion }),
    coreVersion: manifest.coreVersion,
    cardManifestHash: (yield* awaitPort(computeCardManifestHash(cardManifestCodec.encode(manifest)))),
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
});

function projectTrustedPackages(index: RegistryIndex): readonly TrustedPackageV2[] {
  return index.packages.map((pkg): TrustedPackageV2 => {
    const type = pkg.availability === 'available'
      ? pkg.type
      : workshopPackageTypeOf(pkg.packageId);
    if (type === undefined) throw new TypeError('Registry package namespace is invalid');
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
export const recomputeRegistryCardManifestDriftV1 = Effect.fn('registry.publication.recompute-registry-card-manifest-drift-v1')(function* (
  targetManifests: readonly RegistryCardManifestV1[],
  currentIndex: RegistryIndex,
): Effect.fn.Return<RegistryCardManifestDriftProofV1, unknown> {
  const catalog = yield* Effect.forEach(
    [...targetManifests].sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)),
    (manifest) => projectTrustedCardManifest(manifest),
    { concurrency: 'unbounded' },
  ).pipe(
    Effect.map((cardManifests) => trustedCatalogSnapshotDataSchemaV2.parse({
      cardManifests,
      packages: projectTrustedPackages(currentIndex),
    })),
    Effect.catchDefect(Effect.fail),
    Effect.mapError((error) => new RegistryCardManifestDriftError(
      'catalog_invalid',
      { cause: error },
    )),
  );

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
});
