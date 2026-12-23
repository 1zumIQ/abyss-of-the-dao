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
  trustedCardManifestFromDistribution,
  trustedCatalogSnapshotDataSchemaV2,
  type TrustedCardManifestV1,
  type TrustedPackageV2,
} from '@daoyuan/domain/resolution/contracts';
import {
  directCardRelations,
  isHistoricalCardComponentId,
  normalizeReleaseRelations,
  reservedPackageRecord,
} from '@daoyuan/domain/resolution/historical-relations';
import * as Effect from 'effect/Effect';
import { portStep } from '@daoyuan/effect-kit/ports';

type RegistryCardManifestDriftFailureReason =
  | 'catalog_invalid'
  | 'release_incompatible'
  | 'solver_failed';

/**
 * Safe operational error. Package identities and resolver issue payloads stay
 * out of maintenance logs while the reason remains observable.
 */
export class RegistryCardManifestDriftError extends Error {
  readonly _tag = 'RegistryCardManifestDriftError';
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
const projectTrustedCardManifest = (manifest: PublishedCardManifest) => {
  const envelope = publishedCardEnvelope(manifest);
  return portStep(() => computeCardManifestHash(envelope)).pipe(
    Effect.flatMap((hash) => Effect.try({
      try: () => trustedCardManifestFromDistribution(normalizeCardManifest(envelope), hash),
      catch: (cause) => cause,
    })),
    Effect.withSpan('registry.publication.project-trusted-card-manifest'),
  );
};

function projectTrustedPackages(index: RegistryIndex): readonly TrustedPackageV2[] {
  return index.packages.filter((pkg) => (
    reservedPackageRecord(pkg.packageId, pkg.availability === 'withdrawn') !== 'retired'
  )).map((pkg): TrustedPackageV2 => {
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
    const direct = directCardRelations(
      normalizeReleaseRelations({ dependencies: candidate.dependencies, conflicts }, card),
      card.coreVersion,
    );
    if (!direct.coreSupported) continue;
    supported = true;
    if (!direct.blocked) return false;
  }
  return supported;
}

/** Resolves every release of `catalog`; the first one no card can take is refused. */
function countReprovedReleases(catalog: ReturnType<typeof trustedCatalogSnapshotDataSchemaV2.parse>): number {
  let releaseCount = 0;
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
  return releaseCount;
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
): Effect.fn.Return<RegistryCardManifestDriftProofV1, RegistryCardManifestDriftError> {
  const catalog = yield* Effect.forEach(
    [...targetManifests].sort((left, right) => semver.compare(left.coreVersion, right.coreVersion)),
    (manifest) => projectTrustedCardManifest(manifest),
    { concurrency: 'unbounded' },
  ).pipe(
    Effect.flatMap((cardManifests) => Effect.try({
      try: () => trustedCatalogSnapshotDataSchemaV2.parse({
        cardManifests,
        packages: projectTrustedPackages(currentIndex),
      }),
      catch: (cause) => cause,
    })),
    Effect.mapError((error) => new RegistryCardManifestDriftError(
      'catalog_invalid',
      { cause: error },
    )),
  );

  const releaseCount = yield* Effect.try({
    try: () => countReprovedReleases(catalog),
    catch: (cause) => cause instanceof RegistryCardManifestDriftError
      ? cause
      : new RegistryCardManifestDriftError('solver_failed', { cause }),
  });

  return Object.freeze({
    coreVersionCount: catalog.cardManifests.length,
    packageCount: catalog.packages.length,
    releaseCount,
  });
});
