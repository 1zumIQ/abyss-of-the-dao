import 'server-only';

import {
  publishedCardEnvelope,
  type PublishedCardManifest,
  computeCardManifestHash,
  normalizeCardManifest,
} from '@daoyuan/domain/card-manifest';
import semver from 'semver';
import { injectionId } from '@daoyuan/content/versioning/cards';
import { DAOYUAN_CORE_ID, workshopPackageTypeOf } from '@daoyuan/content/workshop-identity';

import type {
  RegistryIndex,
} from '@daoyuan/domain/registry/snapshot';
import { registryReleaseRuntimeEntryCount } from '@daoyuan/domain/registry/snapshot';
import {
  resolvePrePublicationCandidate,
  type PrePublicationPackageCandidateV1,
} from '@daoyuan/domain/resolution';
import {
  trustedCardManifestFromDistribution,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import { isHistoricalCardComponentId, normalizeReleaseRelations, type ResolutionRelation } from '@daoyuan/domain/resolution/historical-relations';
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

/** Keep the full inventory. The pinned Manifest determines each entry's logical owner. */
const projectTrustedCardManifest = Effect.fn('registry.publication.project-trusted-card-manifest')(function* (
  manifest: PublishedCardManifest,
): Effect.fn.Return<TrustedCardManifestV1, unknown> {
  const card = normalizeCardManifest(publishedCardEnvelope(manifest));
  return trustedCardManifestFromDistribution(card, yield* awaitPort(computeCardManifestHash(publishedCardEnvelope(manifest))));
});

function projectTrustedPackages(index: RegistryIndex): readonly TrustedPackageV2[] {
  return index.packages.filter((pkg) => !(pkg.packageId === injectionId && pkg.availability === 'withdrawn')).map((pkg): TrustedPackageV2 => {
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

// Only a release's own unavoidable historical conflicts can exempt it.
// Dependency failures never narrow its direct core support.
function blockedOnEverySupportedCard(
  candidate: PrePublicationPackageCandidateV1,
  cards: readonly TrustedCardManifestV1[],
) {
  const conflicts = Object.fromEntries(Object.entries(candidate.conflicts)
    .filter(([id]) => isHistoricalCardComponentId(id)));
  if (!Object.keys(conflicts).length) return false;
  let supported = false;
  for (const card of cards) {
    const projected = normalizeReleaseRelations({ dependencies: candidate.dependencies, conflicts }, card);
    const matchesCore = ({ targetId, range }: ResolutionRelation) =>
      targetId === DAOYUAN_CORE_ID && semver.satisfies(card.coreVersion, range);
    if (projected.dependencies.some(dep => dep.targetId === DAOYUAN_CORE_ID && !matchesCore(dep))) continue;
    supported = true;
    if (!projected.ineligibleComponentIds.length && !projected.conflicts.some(matchesCore)) return false;
  }
  return supported;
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
        const candidate = releaseCandidate(pkg, release);
        if (blockedOnEverySupportedCard(candidate, catalog.cardManifests)) continue;
        const result = resolvePrePublicationCandidate(candidate, catalog);
        if (!result.resolvable) {
          throw new RegistryCardManifestDriftError('release_incompatible', {
            cause: new Error(JSON.stringify({ packageId: pkg.id, version: release.version,
              dependencies: release.dependencies, conflicts: release.conflicts, attempts: result.attempts })),
          });
        }
        releaseCount += 1;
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
