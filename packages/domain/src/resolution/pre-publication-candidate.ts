import semver from 'semver';
import * as z from 'zod';

import { lowestWorkshopEntryContentVersion } from '@daoyuan/domain/entry-content';
import { workshopPackageTypeOf, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { classifyWorkshopSemverRange } from '@daoyuan/domain/mod-content/semver-policy';
import { packageTypeSchemaV1 } from '@daoyuan/domain/mod-content/manifest';

import {
  coreNodeRefSchema,
  dependencyDeclarationSchemaV1,
  packageNodeRefSchemaV1,
  type ResolverRequest,
  resolverIssueSchema,
  trustedPackageEntryDefinitionsSchema,
  trustedPackageReleaseBaseSchemaV1,
  type TrustedCatalogSnapshotDataV2,
} from './contracts';
import { cardCoreVersionSchema } from '@daoyuan/content/versioning/card-identity';
import { packageIdSchemaV1 } from '@daoyuan/domain/mod-content/primitives';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { findSelectedDependencyPathToCore } from './graph';
import { prepareWorkshopCatalog, toDependencyDeclaration } from './solver';

const CANDIDATE_ARTIFACT_PLACEHOLDER = '0'.repeat(64);

/**
 * Resolution projection of a release before archive bytes exist.
 *
 * Artifact identity and Blob inventory are deliberately absent: validation
 * establishes graph compatibility before the publication builder creates and
 * signs the immutable archive.
 */
export const prePublicationPackageCandidateSchemaV1 = z.strictObject({
  id: packageIdSchemaV1,
  type: packageTypeSchemaV1,
  version: trustedPackageReleaseBaseSchemaV1.shape.version,
  dependencies: trustedPackageReleaseBaseSchemaV1.shape.dependencies,
  conflicts: trustedPackageReleaseBaseSchemaV1.shape.conflicts,
  entries: trustedPackageEntryDefinitionsSchema,
}).superRefine((candidate, context) => {
  if (workshopPackageTypeOf(candidate.id) !== candidate.type) {
    context.addIssue({
      code: 'custom',
      path: ['type'],
      message: 'Package type must match its ID namespace',
    });
  }

  for (const [relationName, relations] of [
    ['dependencies', candidate.dependencies],
    ['conflicts', candidate.conflicts],
  ] as const) {
    for (const [targetId, range] of Object.entries(relations)) {
      if (targetId === candidate.id) {
        context.addIssue({
          code: 'custom',
          path: [relationName, targetId],
          params: { relation: 'self' },
          message: 'A package cannot relate to itself',
        });
      }
      if (classifyWorkshopSemverRange(range) === 'prerelease') {
        context.addIssue({
          code: 'custom',
          path: [relationName, targetId],
          params: { relation: 'prerelease' },
          message: 'Release relationships cannot contain prerelease comparators',
        });
      }
    }
  }

  for (const targetId of Object.keys(candidate.dependencies)) {
    if (targetId in candidate.conflicts) {
      context.addIssue({
        code: 'custom',
        path: ['dependencies', targetId],
        params: { relation: 'overlap' },
        message: 'A target cannot be both a dependency and a conflict',
      });
    }
  }
}).brand<'ParsedPrePublicationCandidate'>();

type ParsedCandidate = z.output<typeof prePublicationPackageCandidateSchemaV1>;
export type PrePublicationPackageCandidateV1 = z.input<
  typeof prePublicationPackageCandidateSchemaV1
>;

const safeSelectedNodeRefSchemaV1 = z.discriminatedUnion('kind', [
  coreNodeRefSchema.strict(),
  packageNodeRefSchemaV1.strict(),
]);

const safeDependencyDeclarationSchemaV1 = dependencyDeclarationSchemaV1.strict();

export const prePublicationCandidateResolutionAttemptSchemaV1 = z.discriminatedUnion(
  'status',
  [
    z.strictObject({
      coreVersion: cardCoreVersionSchema,
      status: z.literal('resolved'),
      loadOrder: z.array(safeSelectedNodeRefSchemaV1).min(2),
      dependencyDeclarations: z.array(safeDependencyDeclarationSchemaV1).min(1),
      dependencyPath: z.array(safeDependencyDeclarationSchemaV1).min(1),
    }),
    z.strictObject({
      coreVersion: cardCoreVersionSchema,
      status: z.literal('failed'),
      issues: z.array(resolverIssueSchema).min(1),
    }),
  ],
).superRefine((attempt, context) => {
  if (attempt.status === 'resolved') {
    const nodeIds = attempt.loadOrder.map(({ id }) => id);
    if (new Set(nodeIds).size !== nodeIds.length) {
      context.addIssue({
        code: 'custom',
        path: ['loadOrder'],
        message: 'Resolved load-order nodes must be unique',
      });
    }
    const nodePositions = new Map(nodeIds.map((id, index) => [id, index]));
    for (const [index, declaration] of attempt.dependencyDeclarations.entries()) {
      const declaredByPosition = nodePositions.get(declaration.declaredById);
      const targetPosition = nodePositions.get(declaration.targetId);
      if (
        declaredByPosition === undefined
        || targetPosition === undefined
        || targetPosition >= declaredByPosition
      ) {
        context.addIssue({
          code: 'custom',
          path: ['dependencyDeclarations', index],
          message: 'Resolved dependency edges must follow the selected load order',
        });
      }
    }
    for (const [index, declaration] of attempt.dependencyPath.entries()) {
      const previous = attempt.dependencyPath[index - 1];
      if (previous && previous.targetId !== declaration.declaredById) {
        context.addIssue({
          code: 'custom',
          path: ['dependencyPath', index],
          message: 'Resolved dependency path declarations must form one chain',
        });
      }
      if (!attempt.dependencyDeclarations.some((candidate) => (
        candidate.declaredById === declaration.declaredById
        && candidate.targetId === declaration.targetId
        && candidate.range === declaration.range
      ))) {
        context.addIssue({
          code: 'custom',
          path: ['dependencyPath', index],
          message: 'Resolved dependency path must use an active dependency edge',
        });
      }
    }
    if (attempt.dependencyPath.at(-1)?.targetId !== DAOYUAN_CORE_ID) {
      context.addIssue({
        code: 'custom',
        path: ['dependencyPath'],
        message: 'Resolved dependency path must terminate at daoyuan.core',
      });
    }
  }
});

export const prePublicationCandidateResolutionSchemaV1 = z.strictObject({
  resolvable: z.boolean(),
  compatibleCoreVersions: z.array(trustedPackageReleaseBaseSchemaV1.shape.version),
  attempts: z.array(prePublicationCandidateResolutionAttemptSchemaV1).min(1),
});

type PrePublicationCandidateResolutionAttemptV1 = z.infer<
  typeof prePublicationCandidateResolutionAttemptSchemaV1
>;

export type PrePublicationCandidateResolutionV1 = z.infer<
  typeof prePublicationCandidateResolutionSchemaV1
>;

function catalogWithCandidate(
  candidate: ParsedCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): TrustedCatalogSnapshotDataV2 {
  // The caller owns catalog decoding; only the candidate changes in this
  // in-memory overlay. Reuse the verified manifests and unrelated packages.
  return {
    cardManifests: snapshot.cardManifests,
    packages: [
      ...snapshot.packages.filter(({ id }) => id !== candidate.id),
      {
        availability: 'available',
        id: candidate.id,
        type: candidate.type,
        releases: [{
          availability: 'available',
          version: candidate.version,
          artifactSha256: CANDIDATE_ARTIFACT_PLACEHOLDER,
          blobIds: [],
          dependencies: candidate.dependencies,
          conflicts: candidate.conflicts,
          contentVersion: lowestWorkshopEntryContentVersion(candidate.entries.map((entry) => (
            { type: entry.kind, operation: entry.operation }
          ))),
          entries: candidate.entries,
        }],
      },
    ],
  };
}

/**
 * Runs the real deterministic resolver for every trusted core manifest and
 * reports whether the candidate is compatible with at least one of them.
 * The candidate replaces all catalog releases with the same package ID so an
 * older published release can never make an invalid candidate appear valid.
 */
export function resolvePrePublicationCandidate(
  candidateValue: PrePublicationPackageCandidateV1,
  snapshot: TrustedCatalogSnapshotDataV2,
): PrePublicationCandidateResolutionV1 {
  return resolveParsedPrePublicationCandidate(
    prePublicationPackageCandidateSchemaV1.parse(candidateValue),
    snapshot,
  );
}

function prepareCandidate(candidate: ParsedCandidate, snapshot: TrustedCatalogSnapshotDataV2) {
  const { resolve } = prepareWorkshopCatalog(catalogWithCandidate(candidate, snapshot));
  return (coreVersion: ResolverRequest['coreVersion']) => resolve({
    coreVersion,
    packages: [{ id: candidate.id, selection: { kind: 'solve' } }],
    candidateSelections: [],
    excludedPackageIds: [],
  });
}

/** Validation only needs one compatible core. Review and approval use the full evidence below. */
export function canResolveParsedPrePublicationCandidate(
  candidate: ParsedCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): boolean {
  const solve = prepareCandidate(candidate, snapshot);
  return snapshot.cardManifests.some(({ coreVersion }) => solve(coreVersion).graph !== null);
}

/** Both inputs have already passed their owning schemas. */
export function resolveParsedPrePublicationCandidate(
  candidate: ParsedCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): PrePublicationCandidateResolutionV1 {
  const solve = prepareCandidate(candidate, snapshot);
  const attempts = [...snapshot.cardManifests]
    .sort((left, right) => semver.compare(left.coreVersion, right.coreVersion))
    .map((manifest): PrePublicationCandidateResolutionAttemptV1 => {
      const { response, graph } = solve(manifest.coreVersion);
      if (graph === null) return { coreVersion: manifest.coreVersion, status: 'failed', issues: response.issues };
      const dependencyPath = findSelectedDependencyPathToCore(graph.nodes, candidate.id);
      // The solver accepts only graphs whose every node reaches the core.
      if (dependencyPath === null) throw new TypeError(`Resolved package ${candidate.id} does not reach the core`);
      return {
        coreVersion: manifest.coreVersion,
        status: 'resolved',
        loadOrder: response.loadOrder,
        dependencyDeclarations: graph.declarations.map(toDependencyDeclaration),
        dependencyPath: dependencyPath.map(toDependencyDeclaration),
      };
    });
  const compatibleCoreVersions = attempts.flatMap((attempt) => (
    attempt.status === 'resolved' ? [attempt.coreVersion] : []
  ));

  return {
    resolvable: compatibleCoreVersions.length > 0,
    compatibleCoreVersions,
    attempts,
  };
}

/**
 * The catalog packages a candidate's resolution can read: its dependency and
 * replacement-owner targets and, transitively, every dependency target of
 * every release of a package reached that way; its conflict targets, which
 * relation checks name; never the candidate's own package, which resolution
 * replaces. Every CardManifest stays.
 */
function prePublicationCandidateClosure(
  candidate: ParsedCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): TrustedCatalogSnapshotDataV2 {
  const packagesById = new Map(snapshot.packages.map((workshopPackage) => [workshopPackage.id, workshopPackage]));
  const included = new Set<string>();
  const pending: string[] = [];
  const reach = (packageId: string) => {
    if (included.has(packageId)) return;
    included.add(packageId);
    pending.push(packageId);
  };
  for (const targetId of Object.keys(candidate.dependencies)) reach(targetId);
  for (const entry of candidate.entries) {
    if (entry.operation === 'replace') reach(entry.target.packageId);
  }
  for (let packageId = pending.pop(); packageId !== undefined; packageId = pending.pop()) {
    for (const release of packagesById.get(packageId)?.releases ?? []) {
      for (const targetId of Object.keys(release.dependencies)) reach(targetId);
    }
  }
  for (const targetId of Object.keys(candidate.conflicts)) included.add(targetId);
  included.delete(candidate.id);
  return {
    cardManifests: snapshot.cardManifests,
    packages: snapshot.packages.filter(({ id }) => included.has(id)),
  };
}

/**
 * The part of `snapshot` that an approval freezes for its candidate: the
 * packages its resolution can read, once resolving against them is proven to
 * give `resolution`, the result against the whole snapshot. Otherwise the
 * whole snapshot, so a frozen catalog never decides differently.
 */
export function freezePrePublicationCandidateCatalog(
  candidate: ParsedCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
  resolution: PrePublicationCandidateResolutionV1 = resolveParsedPrePublicationCandidate(candidate, snapshot),
): TrustedCatalogSnapshotDataV2 {
  const closure = prePublicationCandidateClosure(candidate, snapshot);
  if (closure.packages.length === snapshot.packages.length) return snapshot;
  return canonicalJsonEquals(resolveParsedPrePublicationCandidate(candidate, closure), resolution)
    ? closure
    : snapshot;
}
