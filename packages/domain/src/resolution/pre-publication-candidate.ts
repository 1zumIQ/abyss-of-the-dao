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
  type ResolverIssue,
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

export type ParsedPrePublicationCandidate = z.output<typeof prePublicationPackageCandidateSchemaV1>;
export type PrePublicationPackageCandidateV1 = z.input<
  typeof prePublicationPackageCandidateSchemaV1
>;

const safeSelectedNodeRefSchemaV1 = z.discriminatedUnion('kind', [
  coreNodeRefSchema.strict(),
  packageNodeRefSchemaV1.strict(),
]);

const safeDependencyDeclarationSchemaV1 = dependencyDeclarationSchemaV1.strict();

/** One core the candidate resolves on, with the graph the solver selected. */
export const prePublicationResolvedAttemptSchema = z.strictObject({
  coreVersion: cardCoreVersionSchema,
  status: z.literal('resolved'),
  loadOrder: z.array(safeSelectedNodeRefSchemaV1).min(2),
  dependencyDeclarations: z.array(safeDependencyDeclarationSchemaV1).min(1),
  dependencyPath: z.array(safeDependencyDeclarationSchemaV1).min(1),
}).superRefine((attempt, context) => {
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
});

const prePublicationCandidateResolutionAttemptSchemaV1 = z.discriminatedUnion('status', [
  prePublicationResolvedAttemptSchema,
  z.strictObject({
    coreVersion: cardCoreVersionSchema,
    status: z.literal('failed'),
    issues: z.array(resolverIssueSchema).min(1),
  }),
]);

export const prePublicationCandidateResolutionSchemaV1 = z.strictObject({
  resolvable: z.boolean(),
  compatibleCoreVersions: z.array(trustedPackageReleaseBaseSchemaV1.shape.version),
  attempts: z.array(prePublicationCandidateResolutionAttemptSchemaV1).min(1),
});

/** One constraint the resolver could not meet, with every core version it blocks. */
export const prePublicationResolutionFindingSchema = z.strictObject({
  coreVersions: z.array(cardCoreVersionSchema).min(1),
  issue: resolverIssueSchema,
});

type PrePublicationCandidateResolutionAttemptV1 = z.infer<
  typeof prePublicationCandidateResolutionAttemptSchemaV1
>;
type ResolvedAttempt = z.infer<typeof prePublicationResolvedAttemptSchema>;
type ResolvedCandidate = Exclude<ReturnType<ReturnType<typeof prepareCandidate>>, { graph: null }>;
type PrePublicationResolutionFinding = z.infer<typeof prePublicationResolutionFindingSchema>;

export type PrePublicationCandidateResolutionV1 = z.infer<
  typeof prePublicationCandidateResolutionSchemaV1
>;

function catalogWithCandidate(
  candidate: ParsedPrePublicationCandidate,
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

function prepareCandidate(candidate: ParsedPrePublicationCandidate, snapshot: TrustedCatalogSnapshotDataV2) {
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
  candidate: ParsedPrePublicationCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): boolean {
  const solve = prepareCandidate(candidate, snapshot);
  return snapshot.cardManifests.some(({ coreVersion }) => solve(coreVersion).graph !== null);
}

function byCoreVersion(snapshot: TrustedCatalogSnapshotDataV2) {
  return [...snapshot.cardManifests].sort((left, right) => semver.compare(left.coreVersion, right.coreVersion));
}

function resolvedAttempt(
  candidateId: string,
  coreVersion: ResolvedAttempt['coreVersion'],
  { response, graph }: ResolvedCandidate,
): ResolvedAttempt {
  const dependencyPath = findSelectedDependencyPathToCore(graph.nodes, candidateId);
  // The solver accepts only graphs whose every node reaches the core.
  if (dependencyPath === null) throw new TypeError(`Resolved package ${candidateId} does not reach the core`);
  return {
    coreVersion,
    status: 'resolved',
    loadOrder: response.loadOrder,
    dependencyDeclarations: graph.declarations.map(toDependencyDeclaration),
    dependencyPath: dependencyPath.map(toDependencyDeclaration),
  };
}

/** Both inputs have already passed their owning schemas. */
export function resolveParsedPrePublicationCandidate(
  candidate: ParsedPrePublicationCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): PrePublicationCandidateResolutionV1 {
  const solve = prepareCandidate(candidate, snapshot);
  const attempts = byCoreVersion(snapshot).map(({ coreVersion }): PrePublicationCandidateResolutionAttemptV1 => {
    const result = solve(coreVersion);
    return result.graph === null
      ? { coreVersion, status: 'failed', issues: result.response.issues }
      : resolvedAttempt(candidate.id, coreVersion, result);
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
 * The issues of one failed attempt that name a cause. Backtracking also
 * reports what follows from one: a package has no compatible release after
 * each of its releases failed, and a range excludes some releases although
 * another met it and then failed over a different package.
 */
function causesOf(issues: readonly ResolverIssue[]): ResolverIssue[] {
  // A decision is the releases selected so far and the package to select next.
  const explained = new Set<string>();
  const failedOverAnother = new Set<string>();
  const decided = issues.map((issue) => {
    const rejectedId = issue.code === 'DEPENDENCY_RANGE_UNSATISFIED' ? issue.declaration.targetId
      : issue.code === 'RELEASE_INELIGIBLE' ? issue.packageId : undefined;
    let selected = '';
    for (const { packageId, version } of issue.decisionTrail) {
      const decision = `${selected} ${packageId}`;
      explained.add(decision);
      if (packageId !== rejectedId) failedOverAnother.add(decision);
      selected = `${decision}@${version}`;
    }
    if (rejectedId !== undefined) explained.add(`${selected} ${rejectedId}`);
    return { issue, selected };
  });
  return decided.flatMap(({ issue, selected }) => {
    const follows = issue.code === 'NO_COMPATIBLE_RELEASE' ? explained.has(`${selected} ${issue.packageId}`)
      : issue.code === 'DEPENDENCY_RANGE_UNSATISFIED' && failedOverAnother.has(`${selected} ${issue.declaration.targetId}`);
    return follows ? [] : [issue];
  });
}

/** What the constraint is, whichever branch met it and whichever path reached it. */
function constraintKey(issue: ResolverIssue): string {
  const { decisionTrail: _trail, dependencyPath: _path, ...constraint } = issue;
  return JSON.stringify({ ...constraint, availableVersions: undefined });
}

/**
 * Resolution as an author repairs it: the resolved cores with the exact
 * versions they select, and every constraint that blocks another core.
 *
 * The solver stops at the first dependency it cannot select, after trying
 * every combination of the ones before it. So each direct dependency is solved
 * alone first: one that fails alone fails the candidate, and the others are
 * then solved together without it. A failure is thus never hidden behind an
 * unrelated one. A core outside the candidate's own core range is reported
 * only when that range admits no core at all.
 */
export function explainParsedPrePublicationCandidate(
  candidate: ParsedPrePublicationCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
): Readonly<{
  attempts: readonly ResolvedAttempt[];
  findings: readonly PrePublicationResolutionFinding[];
  /** Newest first. The candidate itself is not a dependency. */
  selectedVersions: ReadonlyMap<string, readonly string[]>;
}> {
  const { [DAOYUAN_CORE_ID]: coreRange, ...packages } = candidate.dependencies;
  const dependencies = Object.entries(packages);
  const solveOnly = (chosen: typeof dependencies) => (
    prepareCandidate({ ...candidate, dependencies: Object.fromEntries(chosen) }, snapshot)
  );
  const coreVersions = byCoreVersion(snapshot).map(({ coreVersion }) => coreVersion);
  const intended = coreVersions.filter((version) => coreRange === undefined || semver.satisfies(version, coreRange));
  const solve = prepareCandidate(candidate, snapshot);
  const alone = intended.length > 0 && dependencies.length > 1
    ? dependencies.map((dependency) => ({ dependency, solve: solveOnly([dependency]) }))
    : [];

  const attempts: ResolvedAttempt[] = [];
  const findings = new Map<string, PrePublicationResolutionFinding>();
  const selected = new Map<string, Set<string>>();
  for (const coreVersion of intended.length > 0 ? intended : coreVersions) {
    const broken = new Map(alone.flatMap(({ dependency, solve: solveAlone }) => {
      const { response } = solveAlone(coreVersion);
      return response.status === 'failed' ? [[dependency, response.issues] as const] : [];
    }));
    const working = dependencies.filter((dependency) => !broken.has(dependency));
    const together = broken.size === 0 ? solve(coreVersion)
      : working.length > 1 ? solveOnly(working)(coreVersion) : null;
    if (broken.size === 0 && together?.graph) {
      attempts.push(resolvedAttempt(candidate.id, coreVersion, together));
      for (const { id, version } of together.graph.nodes) {
        if (id !== candidate.id) selected.set(id, (selected.get(id) ?? new Set()).add(version));
      }
    }
    const failures = [...broken.values(), together?.response.status === 'failed' ? together.response.issues : []];
    for (const issue of failures.flatMap(causesOf)) {
      const key = constraintKey(issue);
      const known = findings.get(key);
      if (!known) {
        findings.set(key, { coreVersions: [coreVersion], issue });
        continue;
      }
      if (!known.coreVersions.includes(coreVersion)) known.coreVersions.push(coreVersion);
      if (known.issue.code === 'DEPENDENCY_RANGE_UNSATISFIED' && issue.code === known.issue.code) {
        known.issue = { ...known.issue, availableVersions: [...new Set([
          ...known.issue.availableVersions, ...issue.availableVersions,
        ])] };
      }
    }
  }

  return {
    attempts,
    findings: [...findings.values()],
    selectedVersions: new Map([...selected].map(([id, versions]) => [id, [...versions].sort(semver.rcompare)])),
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
  candidate: ParsedPrePublicationCandidate,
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
  candidate: ParsedPrePublicationCandidate,
  snapshot: TrustedCatalogSnapshotDataV2,
  resolution: PrePublicationCandidateResolutionV1 = resolveParsedPrePublicationCandidate(candidate, snapshot),
): TrustedCatalogSnapshotDataV2 {
  const closure = prePublicationCandidateClosure(candidate, snapshot);
  if (closure.packages.length === snapshot.packages.length) return snapshot;
  return canonicalJsonEquals(resolveParsedPrePublicationCandidate(candidate, closure), resolution)
    ? closure
    : snapshot;
}
