import 'server-only';

import {
  publishedCardEnvelope,
  type PublishedCardManifest,
  computeCardManifestHash,
  normalizeCardManifest,
} from '@daoyuan/domain/card-manifest';
import semver from 'semver';
import { workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import type {
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import {
  resolvePrePublicationCandidate,
  type PrePublicationPackageCandidateV1,
} from '@daoyuan/domain/resolution';
import {
  trustedCardManifestOfCore,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import { normalizeReleaseRelations } from '@daoyuan/domain/resolution/historical-relations';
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

/**
 * One exact card as the resolver reads it: the single core that owns every
 * built-in entry and relates to nothing. The Index keeps the manifest exactly
 * as published, so its identity stays the hash of that published envelope.
 */
const projectTrustedCardManifest = Effect.fn('registry.publication.project-trusted-card-manifest')(function* (
  manifest: PublishedCardManifest,
): Effect.fn.Return<TrustedCardManifestV1, unknown> {
  const card = normalizeCardManifest(publishedCardEnvelope(manifest));
  return trustedCardManifestOfCore({
    coreVersion: card.coreVersion,
    cardManifestHash: (yield* awaitPort(computeCardManifestHash(publishedCardEnvelope(manifest)))),
    ...(card.contentVersion === undefined ? {} : { contentVersion: card.contentVersion }),
    entries: card.entries.map(({ entryId, kind, defaultEnabled }) => ({ entryId, kind, defaultEnabled })),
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
 * restored later. Each card is the single core, and the resolver reads each
 * release's signed relations as resolution does; `releaseCount` counts the
 * releases re-proved, which excludes those ineligible on every card.
 *
 * Registry projections do not carry entry bodies or Blob inventories. Those
 * fields do not participate in dependency/core closure, so the recomputation
 * uses empty placeholders while preserving every exact package version,
 * artifact identity, dependency, and conflict from the verified Index.
 */
export const recomputeRegistryCardManifestDriftV1 = Effect.fn('registry.publication.recompute-registry-card-manifest-drift-v1')(function* (
  targetManifests: readonly PublishedCardManifest[],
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
        // A release that conflicts with a card component is ineligible on
        // every card, whatever the manifest set; no manifest change can make
        // it installable or break it, so it has nothing to re-prove. Its
        // signed relations stay in the catalog, where the resolver itself
        // refuses to select it for any dependent.
        if (normalizeReleaseRelations(release).ineligibleComponentIds.length > 0) continue;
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
