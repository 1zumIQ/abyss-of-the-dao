import semver from 'semver';
import { cardDlcs, builtinDlcsForManifest, isCardOwner, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { codeUnitCut, compareBinaryText } from '@daoyuan/schema/text';

import type {
  FailedResponse,
  ResolverIssue,
  ResolverRequest,
  ResolvedResponse,
  SelectedNodeRef,
  TrustedCardManifestV1,
  TrustedCatalogSnapshotDataV2,
  TrustedPackageReleaseV2,
  TrustedPackageV2,
} from './contracts';
import { ResolverVersion } from './contracts';
import {
  analyzeSelectedDependencyGraph,
  type SelectedDependencyDeclaration,
  type SelectedResolutionNode,
} from './graph';
import {
  builtinDlcNode,
  normalizeReleaseRelations,
  type NormalizedReleaseRelations,
  type ResolutionRelation,
} from './historical-relations';

// The graph needs relations and availability. Artifact selections apply only to releases.
type Candidate = TrustedPackageReleaseV2 | (ReturnType<typeof builtinDlcNode> & {
  availability: 'available';
  artifactSha256?: never;
});

type SolverPackage = TrustedPackageV2 | {
  id: string;
  type: 'dlc';
  availability: 'available';
  releases: Candidate[];
};

type RequestedPackage = ResolverRequest['packages'][number];
type PackageSelection = RequestedPackage['selection'];
type DependencyDeclaration = ResolverIssue['dependencyPath'][number];
type ResolvedPackage = ResolvedResponse['packages'][number];
type ResolvedPackageSelection = ResolvedPackage['selection'];

type SelectedPackage = Readonly<{
  package: SolverPackage;
  release: Candidate;
  selection: ResolvedPackageSelection;
}>;

type SolverContext = Readonly<{
  request: ResolverRequest;
  manifest: TrustedCardManifestV1;
  ranges: Map<string, { parsed: semver.Range; versions: Map<string, boolean> }>;
  availableReleases: WeakMap<SolverPackage, Candidate[]>;
  relations: WeakMap<Candidate, NormalizedReleaseRelations>;
  packagesById: ReadonlyMap<string, SolverPackage>;
  selectionsByPackageId: ReadonlyMap<string, PackageSelection>;
  excludedPackageIds: ReadonlySet<string>;
}>;

type SearchState = {
  undo: (() => void)[];
  hasConflicts: boolean;
  selectedPackages: Map<string, SelectedPackage>;
  pendingPackages: Set<string>;
  constraints: Map<string, DependencyDeclaration[]>;
  dependencyPaths: Map<string, DependencyDeclaration[]>;
  declarationPaths: Map<string, DependencyDeclaration[]>;
  decisionTrail: Array<{ packageId: string; version: string }>;
};

/** The selection the solver validated, so callers read its edges instead of rebuilding them. */
type SelectedGraph = Readonly<{
  nodes: readonly SelectedResolutionNode[];
  declarations: readonly SelectedDependencyDeclaration[];
  loadOrder: readonly string[];
}>;

/** A response for the wire, with the graph its load order came from. */
type WorkshopResolution =
  | Readonly<{ response: ResolvedResponse; graph: SelectedGraph }>
  | Readonly<{ response: FailedResponse; graph: null }>;

type SearchResult =
  | { success: true; state: SearchState; graph: SelectedGraph }
  | { success: false; issues: ResolverIssue[] };

type CandidateRejection = Readonly<{
  version: string;
  issues: ResolverIssue[];
}>;

const MAX_ISSUE_MESSAGE_LENGTH = 1_000;

// UTF-8 and UTF-16 order agree for BMP text excluding surrogate code units.
function compareBinary(left: string, right: string): number {
  if (left === right) return 0;
  if (/[\ud800-\udfff]/.test(left) || /[\ud800-\udfff]/.test(right)) {
    return compareBinaryText(left, right);
  }
  return left < right ? -1 : 1;
}

function boundedIssueMessage(message: string): string {
  if (message.length <= MAX_ISSUE_MESSAGE_LENGTH) {
    return message;
  }

  const prefix = message.slice(0, codeUnitCut(message, MAX_ISSUE_MESSAGE_LENGTH - 3));
  return `${prefix.trimEnd()}...`;
}

function compareDeclarations(
  left: DependencyDeclaration,
  right: DependencyDeclaration,
): number {
  return compareBinary(left.declaredById, right.declaredById)
    || compareBinary(left.targetId, right.targetId)
    || compareBinary(left.range, right.range);
}

// Branches overwrite map entries with fresh arrays. Save just the old binding
// and restore in reverse order when a candidate fails.
function setBranchValue<K, V>(state: SearchState, map: Map<K, V>, key: K, value: V): void {
  const previous = map.get(key);
  state.undo.push(() => { if (previous === undefined) map.delete(key); else map.set(key, previous); });
  map.set(key, value);
}

function rollback(state: SearchState, checkpoint: number): void {
  while (state.undo.length > checkpoint) state.undo.pop()!();
}

function issueBase(
  state: SearchState,
  message: string,
  dependencyPath: readonly DependencyDeclaration[] = [],
) {
  return {
    message: boundedIssueMessage(message),
    decisionTrail: [...state.decisionTrail],
    dependencyPath: [...dependencyPath],
  };
}

function emptyIssueBase(message: string) {
  return {
    message: boundedIssueMessage(message),
    decisionTrail: [],
    dependencyPath: [],
  };
}

function failure(
  issues: readonly ResolverIssue[],
): Extract<SearchResult, { success: false }> {
  return { success: false, issues: [...issues] };
}

// issueBase serializes message, decisionTrail, then dependencyPath. Most diagnostic
// ties diverge in a branch decision. Compare that prefix before encoding the rest.
function compareIssueTrails(a: ResolverIssue, b: ResolverIssue): number {
  const left = a.decisionTrail;
  const right = b.decisionTrail;
  const common = Math.min(left.length, right.length);
  for (let i = 0; i < common; i++) {
    const x = left[i]!;
    const y = right[i]!;
    if (x !== y && (x.packageId !== y.packageId || x.version !== y.version)) {
      return compareBinary(JSON.stringify(x), JSON.stringify(y));
    }
  }
  // At the first difference: ']' precedes '{' in an empty array, ',' precedes ']'
  // after a shared item. These orders are part of the historical diagnostic output.
  return common === 0 ? left.length - right.length : right.length - left.length;
}

function stableIssues(issues: readonly ResolverIssue[]): ResolverIssue[] {
  if (issues.length < 2) return [...issues];
  const sorted = [...issues].sort((a, b) => compareBinary(a.code, b.code)
    || compareBinary(a.message, b.message) || compareIssueTrails(a, b));
  const result: ResolverIssue[] = [];
  for (let i = 0; i < sorted.length;) {
    const first = sorted[i]!;
    let end = i + 1;
    while (end < sorted.length && sorted[end]!.code === first.code && sorted[end]!.message === first.message
      && compareIssueTrails(first, sorted[end]!) === 0) end++;
    if (end === i + 1) result.push(first);
    else {
      const unique = new Map<string, ResolverIssue>();
      for (let j = i; j < end; j++) {
        const issue = sorted[j]!;
        unique.set(JSON.stringify(issue), issue);
      }
      for (const [, issue] of [...unique].sort(([a], [b]) => compareBinary(a, b))) result.push(issue);
    }
    i = end;
  }
  return result;
}

/**
 * The relations of one exact release as resolution reads them: historical
 * component relations interpreted, every constraint kept. The catalog's
 * relation maps are never rewritten.
 */
function relationsOf(context: SolverContext, release: Candidate): NormalizedReleaseRelations {
  let relations = context.relations.get(release);
  if (!relations) {
    relations = 'packageId' in release
      ? { dependencies: release.dependencies, conflicts: [], ineligibleComponentIds: [] }
      : normalizeReleaseRelations(release, context.manifest);
    context.relations.set(release, relations);
  }
  return relations;
}

/** Whether a historical conflict has no unambiguous owner on this card. */
function isIneligible(context: SolverContext, release: Candidate): boolean {
  return relationsOf(context, release).ineligibleComponentIds.length > 0;
}

function availableReleases(context: SolverContext, pkg: SolverPackage) {
  let releases = context.availableReleases.get(pkg);
  if (!releases) {
    releases = pkg.releases.filter(({ availability }) => availability === 'available')
      .sort((left, right) => semver.rcompare(left.version, right.version));
    context.availableReleases.set(pkg, releases);
  }
  return releases;
}

function ineligibleIssue(
  context: SolverContext,
  base: ReturnType<typeof issueBase>,
  packageId: string,
  release: Candidate,
): ResolverIssue {
  return {
    ...base,
    code: 'RELEASE_INELIGIBLE',
    packageId: packageId as SolverPackage['id'],
    version: release.version,
    componentIds: [...relationsOf(context, release).ineligibleComponentIds],
  };
}

function ineligibleMessage(packageId: string, release: Candidate): string {
  return `Release ${packageId}@${release.version} conflicts with a card component and cannot be installed`;
}

function satisfies(context: SolverContext, version: string, range: string): boolean {
  let entry = context.ranges.get(range);
  if (!entry) {
    try {
      entry = { parsed: new semver.Range(range), versions: new Map() };
    } catch {
      // No version satisfies a range that does not parse.
      return false;
    }
    context.ranges.set(range, entry);
  }
  let matches = entry.versions.get(version);
  if (matches === undefined) {
    matches = entry.parsed.test(version);
    entry.versions.set(version, matches);
  }
  return matches;
}

function declarationKey(declaration: DependencyDeclaration): string {
  return `${declaration.declaredById}\0${declaration.targetId}\0${declaration.range}`;
}

function comparePaths(left: DependencyDeclaration[], right: DependencyDeclaration[]): number {
  for (let index = 0; index < left.length; index++) {
    if (left[index] === right[index]) continue;
    // Preserve the historical ordering of escaped range strings.
    const a = left[index]!;
    const b = right[index]!;
    const order = compareBinary(a.declaredById, b.declaredById) || compareBinary(a.targetId, b.targetId)
      || (a.range === b.range ? 0 : compareBinary(JSON.stringify(a.range), JSON.stringify(b.range)));
    if (order) return order;
  }
  return 0;
}

function addConstraint(
  state: SearchState,
  declaration: DependencyDeclaration,
  path: readonly DependencyDeclaration[],
) {
  const existing = state.constraints.get(declaration.targetId) ?? [];
  if (!existing.some((candidate) => compareDeclarations(candidate, declaration) === 0)) {
    setBranchValue(state, state.constraints,
      declaration.targetId,
      [...existing, declaration].sort(compareDeclarations),
    );
  }

  const existingPath = state.dependencyPaths.get(declaration.targetId);
  const nextPath = [...path, declaration];
  if (
    existingPath === undefined
    || nextPath.length < existingPath.length
    || (
      nextPath.length === existingPath.length
      && comparePaths(nextPath, existingPath) < 0
    )
  ) {
    setBranchValue(state, state.dependencyPaths, declaration.targetId, nextPath);
  }

  const key = declarationKey(declaration);
  const existingDeclarationPath = state.declarationPaths.get(key);
  if (
    existingDeclarationPath === undefined
    || nextPath.length < existingDeclarationPath.length
    || (
      nextPath.length === existingDeclarationPath.length
      && comparePaths(nextPath, existingDeclarationPath) < 0
    )
  ) {
    setBranchValue(state, state.declarationPaths, key, nextPath);
  }
}

function pathForDeclaration(
  state: SearchState,
  declaration: DependencyDeclaration,
): readonly DependencyDeclaration[] {
  return state.declarationPaths.get(declarationKey(declaration)) ?? [declaration];
}

function constraintsFor(
  state: SearchState,
  nodeId: string,
): readonly DependencyDeclaration[] {
  return state.constraints.get(nodeId) ?? [];
}

function rangeIssue(
  state: SearchState,
  declaration: DependencyDeclaration,
  availableVersions: readonly string[],
): ResolverIssue {
  const dependencyPath = pathForDeclaration(state, declaration);
  return {
    ...issueBase(
      state,
      `${declaration.targetId} has no version satisfying ${declaration.range}`,
      dependencyPath,
    ),
    code: 'DEPENDENCY_RANGE_UNSATISFIED',
    declaration,
    availableVersions: [...availableVersions],
  };
}

function unavailableDependencyIssue(
  state: SearchState,
  declaration: DependencyDeclaration,
): ResolverIssue {
  return {
    ...issueBase(
      state,
      `Dependency target ${declaration.targetId} is unavailable`,
      pathForDeclaration(state, declaration),
    ),
    code: 'DEPENDENCY_TARGET_UNAVAILABLE',
    declaration,
  };
}

function excludedPackageIssue(
  state: SearchState,
  declaration: DependencyDeclaration,
): ResolverIssue {
  return {
    ...issueBase(
      state,
      `Dependency target ${declaration.targetId} is explicitly excluded`,
      pathForDeclaration(state, declaration),
    ),
    code: 'PACKAGE_EXCLUDED',
    packageId: declaration.targetId as ResolverRequest['excludedPackageIds'][number],
    declaration,
  };
}

function selectedVersion(context: SolverContext, state: SearchState, nodeId: string): string | null {
  return nodeId === DAOYUAN_CORE_ID
    ? context.manifest.coreVersion
    : state.selectedPackages.get(nodeId)?.release.version ?? null;
}

function validateSelectedConstraints(
  context: SolverContext,
  state: SearchState,
): ResolverIssue[] {
  const issues: ResolverIssue[] = [];

  for (const [nodeId, declarations] of [...state.constraints].sort(([left], [right]) => (
    compareBinary(left, right)
  ))) {
    const version = selectedVersion(context, state, nodeId);
    if (version === null) {
      continue;
    }

    for (const declaration of declarations) {
      if (!satisfies(context, version, declaration.range)) {
        const packageRecord = context.packagesById.get(nodeId);
        const availableVersions = packageRecord?.availability === 'available'
          ? availableReleases(context, packageRecord).map(({ version }) => version)
          : [version];
        issues.push(rangeIssue(state, declaration, availableVersions));
      }
    }
  }

  return stableIssues(issues);
}

function expandDependencies(
  context: SolverContext,
  state: SearchState,
  declaredById: string,
  dependencies: readonly ResolutionRelation[],
  parentConstraintsValid = false,
): ResolverIssue[] {
  const issues: ResolverIssue[] = [];
  const parentPath = state.dependencyPaths.get(declaredById) ?? [];
  const broken: DependencyDeclaration[] = [];

  // Several constraints may name one target; each is declared and checked.
  const ordered = [...dependencies].sort((left, right) => (
    compareBinary(left.targetId, right.targetId) || compareBinary(left.range, right.range)
  ));
  for (const { targetId, range } of ordered) {
    const declaration: DependencyDeclaration = {
      declaredById,
      targetId,
      range,
    };
    addConstraint(state, declaration, parentPath);

    // The core is the fixed root: its version is the exact card's.
    if (targetId === DAOYUAN_CORE_ID) {
      if (!satisfies(context, context.manifest.coreVersion, range)) {
        issues.push(rangeIssue(state, declaration, [context.manifest.coreVersion]));
      }
      continue;
    }

    if (context.excludedPackageIds.has(targetId)) {
      issues.push(excludedPackageIssue(state, declaration));
      continue;
    }

    const packageRecord = context.packagesById.get(targetId);
    const retainedDependency = context.selectionsByPackageId.get(targetId)?.kind === 'retain-exact';
    if (!packageRecord || (packageRecord.availability !== 'available' && !retainedDependency)) {
      issues.push(unavailableDependencyIssue(state, declaration));
      continue;
    }

    const selected = state.selectedPackages.get(targetId);
    if (!selected) {
      if (!state.pendingPackages.has(targetId)) {
        state.pendingPackages.add(targetId);
        state.undo.push(() => { state.pendingPackages.delete(targetId); });
      }
    } else if (!satisfies(context, selected.release.version, range)) broken.push(declaration);
  }

  // Previously selected nodes satisfied their constraints before expansion.
  // Core ranges were checked above and candidate ranges before selection.
  // Recover the complete diagnostics if a new edge breaks the graph.
  if (!broken.length && !issues.length) return [];
  if (parentConstraintsValid && !issues.length) {
    // No missing target. Only these new declarations can invalidate
    // previously selected versions.
    return stableIssues(broken.map(declaration => {
      const selected = state.selectedPackages.get(declaration.targetId)!;
      const versions = selected.package.availability === 'available'
        ? availableReleases(context, selected.package).map(release => release.version) : [selected.release.version];
      return rangeIssue(state, declaration, versions);
    }));
  }
  return stableIssues([
    ...issues,
    ...validateSelectedConstraints(context, state),
  ]);
}

function selectedNodes(
  context: SolverContext,
  state: SearchState,
): Array<{
  id: string;
  version: string;
  conflicts: readonly ResolutionRelation[];
}> {
  return [
    // The core declares no relation of its own.
    { id: DAOYUAN_CORE_ID as string, version: context.manifest.coreVersion as string, conflicts: [] },
    ...[...state.selectedPackages.entries()].map(([id, selected]) => ({
      id,
      version: selected.release.version,
      conflicts: relationsOf(context, selected.release).conflicts,
    })),
  ].sort((left, right) => compareBinary(left.id, right.id));
}

function conflictIssues(
  context: SolverContext,
  state: SearchState,
): ResolverIssue[] {
  if (!state.hasConflicts) return [];
  const nodes = selectedNodes(context, state);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const declarationsByPair = new Map<string, DependencyDeclaration[]>();

  for (const node of nodes) {
    for (const { targetId, range } of node.conflicts) {
      const target = byId.get(targetId);
      if (!target || !satisfies(context, target.version, range)) {
        continue;
      }

      const pair = [node.id, targetId].sort(compareBinary);
      const pairKey = `${pair[0]}\u0000${pair[1]}`;
      const declaration: DependencyDeclaration = {
        declaredById: node.id,
        targetId,
        range,
      };
      declarationsByPair.set(
        pairKey,
        [...(declarationsByPair.get(pairKey) ?? []), declaration]
          .sort(compareDeclarations),
      );
    }
  }

  return [...declarationsByPair.entries()]
    .sort(([left], [right]) => compareBinary(left, right))
    .map(([, declarations]) => {
      const first = declarations[0];
      if (!first) {
        throw new Error('Conflict declaration group must not be empty');
      }
      return {
        ...issueBase(
          state,
          `${first.declaredById} conflicts with ${first.targetId}`,
          state.dependencyPaths.get(first.declaredById) ?? [],
        ),
        code: 'NODE_CONFLICT' as const,
        declarations,
      };
    });
}

function graphNodes(
  context: SolverContext,
  state: SearchState,
): SelectedResolutionNode[] {
  return [
    { id: DAOYUAN_CORE_ID, kind: 'core' as const, version: context.manifest.coreVersion, dependencies: [], conflicts: [] },
    ...[...state.selectedPackages.entries()].map(([id, selected]) => {
      const relations = relationsOf(context, selected.release);
      return {
        id,
        kind: selected.package.type,
        version: selected.release.version,
        dependencies: relations.dependencies,
        conflicts: relations.conflicts,
      };
    }),
  ];
}

export function toDependencyDeclaration(
  declaration: SelectedDependencyDeclaration,
): DependencyDeclaration {
  return {
    declaredById: declaration.dependentId,
    targetId: declaration.dependencyId,
    range: declaration.range,
  };
}

function validateCompleteGraph(
  context: SolverContext,
  state: SearchState,
): SearchResult {
  const nodes = graphNodes(context, state);
  const analysis = analyzeSelectedDependencyGraph(nodes);
  const issues: ResolverIssue[] = [];

  for (const missing of analysis.missingDependencies) {
    const declaration = toDependencyDeclaration(missing.declaration);
    issues.push(unavailableDependencyIssue(state, declaration));
  }

  for (const cycle of analysis.cycles) {
    const declarations = cycle.declarations
      .map(toDependencyDeclaration)
      .sort(compareDeclarations);
    issues.push({
      ...issueBase(
        state,
        `Dependency cycle contains ${cycle.nodes.map(({ id }) => id).join(', ')}`,
        declarations,
      ),
      code: 'DEPENDENCY_CYCLE',
      declarations,
    });
  }

  for (const node of analysis.unreachableFromCore) {
    issues.push({
      ...issueBase(
        state,
        `${node.id} cannot reach ${DAOYUAN_CORE_ID}`,
        state.dependencyPaths.get(node.id) ?? [],
      ),
      code: 'CORE_UNREACHABLE',
      nodeId: node.id,
    });
  }

  if (issues.length > 0 || analysis.loadOrder === null) {
    return failure(stableIssues(issues.length > 0 ? issues : [{
      ...issueBase(state, 'The selected dependency graph is invalid'),
      code: 'CORE_UNREACHABLE',
      nodeId: DAOYUAN_CORE_ID,
    }]));
  }

  return {
    success: true,
    state,
    graph: { nodes, declarations: analysis.declarations, loadOrder: analysis.loadOrder },
  };
}

function candidateConstraintIssues(
  context: SolverContext,
  state: SearchState,
  packageRecord: SolverPackage,
  release: Candidate,
): ResolverIssue[] {
  return constraintsFor(state, packageRecord.id)
    .filter((declaration) => !satisfies(context, release.version, declaration.range))
    .map((declaration) => rangeIssue(
      state,
      declaration,
      availableReleases(context, packageRecord).map(({ version }) => version),
    ));
}

function noCompatibleIssue(
  state: SearchState,
  packageId: string,
): ResolverIssue {
  return {
    ...issueBase(
      state,
      `No compatible release is available for ${packageId}`,
      state.dependencyPaths.get(packageId) ?? [],
    ),
    code: 'NO_COMPATIBLE_RELEASE',
    packageId,
  };
}

function selectionForCandidate(
  requestedSelection: PackageSelection | undefined,
  rejectedHigherCandidates: readonly CandidateRejection[],
): ResolvedPackageSelection {
  if (requestedSelection?.kind === 'retain-exact') {
    return { kind: 'retained-exact' };
  }
  if (requestedSelection?.kind === 'pin') {
    return { kind: 'pinned' };
  }
  if (rejectedHigherCandidates.length === 0) {
    return { kind: 'highest-available' };
  }
  return {
    kind: 'constrained',
    rejectedHigherCandidates: rejectedHigherCandidates.map(({ version, issues }) => ({
      version,
      issues: stableIssues(issues),
    })),
  };
}

function candidateReleases(
  context: SolverContext,
  packageRecord: SolverPackage,
  requestedSelection: PackageSelection | undefined,
): Candidate[] {
  if (requestedSelection?.kind === 'retain-exact') {
    return packageRecord.releases.filter(({ version, artifactSha256 }) => (
      version === requestedSelection.version
      && artifactSha256 === requestedSelection.artifactSha256
    ));
  }

  const sorted = availableReleases(context, packageRecord);
  if (requestedSelection?.kind !== 'pin') {
    return sorted;
  }
  return sorted.filter(({ version, artifactSha256 }) => (
    version === requestedSelection.version
    && artifactSha256 === requestedSelection.artifactSha256
  ));
}

function search(context: SolverContext, state: SearchState): SearchResult {
  const currentConflicts = conflictIssues(context, state);
  if (currentConflicts.length > 0) {
    return failure(currentConflicts);
  }

  let pendingId: string | undefined;
  for (const id of state.pendingPackages) {
    if (pendingId === undefined || compareBinary(id, pendingId) < 0) pendingId = id;
  }
  if (pendingId === undefined) {
    return validateCompleteGraph(context, state);
  }

  const packageRecord = context.packagesById.get(pendingId);
  const requestedSelection = context.selectionsByPackageId.get(pendingId);
  const retainedExact = requestedSelection?.kind === 'retain-exact';
  if (!packageRecord || (packageRecord.availability !== 'available' && !retainedExact)) {
    const declaration = constraintsFor(state, pendingId)[0];
    if (declaration) {
      return failure([unavailableDependencyIssue(state, declaration)]);
    }
    return failure([noCompatibleIssue(state, pendingId)]);
  }

  const candidates = candidateReleases(context, packageRecord, requestedSelection);
  if (candidates.length === 0) {
    if (requestedSelection?.kind === 'pin') {
      const pin = requestedSelection;
      const matchingVersion = packageRecord.releases.find((release) => (
        release.availability === 'available'
        && release.version === pin.version
      ));
      return failure([{
        ...issueBase(
          state,
          `Pinned release ${pendingId}@${pin.version} is unavailable`,
          state.dependencyPaths.get(pendingId) ?? [],
        ),
        code: 'PINNED_RELEASE_UNAVAILABLE',
        packageId: pendingId,
        version: pin.version,
        artifactSha256: pin.artifactSha256,
        reason: matchingVersion ? 'artifact_mismatch' : 'version_missing',
      }]);
    }
    if (requestedSelection?.kind === 'retain-exact') {
      const retained = requestedSelection;
      const matchingVersion = packageRecord.releases.find(({ version }) => (
        version === retained.version
      ));
      return failure([{
        ...issueBase(
          state,
          `Retained release ${pendingId}@${retained.version} is unavailable`,
          state.dependencyPaths.get(pendingId) ?? [],
        ),
        code: 'RETAINED_RELEASE_UNAVAILABLE',
        packageId: pendingId,
        version: retained.version,
        artifactSha256: retained.artifactSha256,
        reason: matchingVersion ? 'artifact_mismatch' : 'version_missing',
      }]);
    }
    return failure([noCompatibleIssue(state, pendingId)]);
  }

  const rejectedHigherCandidates: CandidateRejection[] = [];
  const allFailures: ResolverIssue[] = [];

  for (const release of candidates) {
    // A conflict whose owner cannot be determined blocks this release. An
    // unpinned solve moves on to the next release; a pinned or retained one
    // has no other candidate and fails with this issue.
    if (isIneligible(context, release)) {
      const issue = ineligibleIssue(
        context,
        issueBase(state, ineligibleMessage(pendingId, release), state.dependencyPaths.get(pendingId) ?? []),
        pendingId,
        release,
      );
      rejectedHigherCandidates.push({ version: release.version, issues: [issue] });
      allFailures.push(issue);
      continue;
    }
    const constraintIssues = candidateConstraintIssues(context, state, packageRecord, release);
    if (constraintIssues.length > 0) {
      rejectedHigherCandidates.push({ version: release.version, issues: constraintIssues });
      allFailures.push(...constraintIssues);
      continue;
    }

    const checkpoint = state.undo.length;
    const previousConflicts = state.hasConflicts;
    state.undo.push(() => {
      state.hasConflicts = previousConflicts;
      state.pendingPackages.add(pendingId);
      state.selectedPackages.delete(pendingId);
      state.decisionTrail.pop();
    });
    state.pendingPackages.delete(pendingId);
    state.hasConflicts ||= relationsOf(context, release).conflicts.length > 0;
    state.selectedPackages.set(pendingId, {
      package: packageRecord,
      release,
      selection: selectionForCandidate(requestedSelection, rejectedHigherCandidates),
    });
    state.decisionTrail.push({ packageId: pendingId, version: release.version });

    const expansionIssues = expandDependencies(
      context,
      state,
      pendingId,
      relationsOf(context, release).dependencies,
      true,
    );
    const branch = expansionIssues.length > 0
      ? failure(expansionIssues)
      : search(context, state);

    if (branch.success) return branch;

    rollback(state, checkpoint);
    const branchIssues = stableIssues(branch.issues);
    rejectedHigherCandidates.push({ version: release.version, issues: branchIssues });
    allFailures.push(...branchIssues);
  }

  // A pinned or retained release has exactly one candidate. When that release
  // is ineligible, the issue that names it is the whole answer.
  if (requestedSelection?.kind === 'pin' || requestedSelection?.kind === 'retain-exact') {
    const ineligible = allFailures.filter(({ code }) => code === 'RELEASE_INELIGIBLE');
    if (ineligible.length > 0) return failure(stableIssues(ineligible));
  }
  return failure(stableIssues([
    noCompatibleIssue(state, pendingId),
    ...allFailures,
  ]));
}

function requestedPackageIssue(
  requestPackage: RequestedPackage,
  packageRecord: SolverPackage | undefined,
): ResolverIssue | null {
  const selection = requestPackage.selection;
  if (selection.kind === 'retain-exact') {
    const exactRelease = packageRecord?.releases.find(({ version, artifactSha256 }) => (
      version === selection.version
      && artifactSha256 === selection.artifactSha256
    ));
    if (exactRelease) {
      return null;
    }

    const matchingVersion = packageRecord?.releases.find(({ version }) => (
      version === selection.version
    ));
    return {
      ...emptyIssueBase(
        `Retained release ${requestPackage.id}@${selection.version} is unavailable`,
      ),
      code: 'RETAINED_RELEASE_UNAVAILABLE',
      packageId: requestPackage.id,
      version: selection.version,
      artifactSha256: selection.artifactSha256,
      reason: !packageRecord
        ? 'package_unavailable'
        : matchingVersion
          ? 'artifact_mismatch'
          : 'version_missing',
    };
  }

  if (selection.kind === 'pin' && (
    !packageRecord
    || packageRecord.availability !== 'available'
    || !packageRecord.releases.some(({ availability, version, artifactSha256 }) => (
      availability === 'available'
      && version === selection.version
      && artifactSha256 === selection.artifactSha256
    ))
  )) {
    const matchingVersion = packageRecord?.availability === 'available'
      ? packageRecord.releases.find((release) => (
          release.availability === 'available'
          && release.version === selection.version
        ))
      : undefined;
    const reason = !packageRecord || packageRecord.availability !== 'available'
      ? 'package_unavailable'
      : matchingVersion
        ? 'artifact_mismatch'
        : 'version_missing';
    return {
      ...emptyIssueBase(
        `Pinned release ${requestPackage.id}@${selection.version} is unavailable`,
      ),
      code: 'PINNED_RELEASE_UNAVAILABLE',
      packageId: requestPackage.id,
      version: selection.version,
      artifactSha256: selection.artifactSha256,
      reason,
    };
  }

  if (!packageRecord || packageRecord.availability !== 'available') {
    return {
      ...emptyIssueBase(`Requested package ${requestPackage.id} is unavailable`),
      code: 'REQUESTED_PACKAGE_UNAVAILABLE',
      packageId: requestPackage.id,
      reason: packageRecord?.availability === 'unavailable'
        ? packageRecord.reason
        : 'unknown',
    };
  }

  return null;
}

function initialState(
  context: SolverContext,
): Extract<SearchResult, { success: false }> | SearchState {
  const state: SearchState = {
    undo: [],
    hasConflicts: false,
    selectedPackages: new Map(),
    pendingPackages: new Set(),
    constraints: new Map(),
    dependencyPaths: new Map(),
    declarationPaths: new Map(),
    decisionTrail: [],
  };

  const requestedIssues = context.request.packages
    .map((requestPackage) => requestedPackageIssue(
      requestPackage,
      context.packagesById.get(requestPackage.id),
    ))
    .filter((issue): issue is ResolverIssue => issue !== null);
  if (requestedIssues.length > 0) {
    return failure(stableIssues(requestedIssues));
  }

  // The core is the only root; every other node is a package.
  state.dependencyPaths.set(DAOYUAN_CORE_ID, []);

  for (const requestedPackage of context.request.packages) {
    state.pendingPackages.add(requestedPackage.id);
    state.dependencyPaths.set(requestedPackage.id, []);
  }

  return state;
}

function selectedNodeRef(id: string): SelectedNodeRef {
  return id === DAOYUAN_CORE_ID
    ? { kind: 'core', id: DAOYUAN_CORE_ID }
    : { kind: 'package', id: id as SolverPackage['id'] };
}

function resolvedResponse(
  context: SolverContext,
  result: Extract<SearchResult, { success: true }>,
): ResolvedResponse {
  const { state } = result;
  return {
    status: 'resolved',
    resolverVersion: ResolverVersion,
    core: {
      id: DAOYUAN_CORE_ID,
      version: context.manifest.coreVersion,
      cardManifestHash: context.manifest.cardManifestHash,
    },
    packages: [...state.selectedPackages.entries()]
      .sort(([left], [right]) => compareBinary(left, right))
      .map(([id, selected]) => ({
        id: id as SolverPackage['id'],
        version: selected.release.version,
        ...('packageId' in selected.release
          ? { type: 'dlc' as const, builtin: true as const }
          : {
              type: selected.package.type,
              artifactSha256: selected.release.artifactSha256,
              blobIds: [...selected.release.blobIds].sort(compareBinary),
            }),
        selection: selected.selection,
      })),
    loadOrder: result.graph.loadOrder.map(selectedNodeRef),
  };
}

function failedResponse(
  issues: readonly ResolverIssue[],
  manifest?: TrustedCardManifestV1,
): FailedResponse {
  return {
    status: 'failed',
    resolverVersion: ResolverVersion,
    ...(manifest
      ? {
          core: {
            version: manifest.coreVersion,
            cardManifestHash: manifest.cardManifestHash,
          },
        }
      : {}),
    issues: stableIssues(issues),
  };
}

/**
 * Resolves installation requests against a decoded, trusted immutable catalog
 * snapshot. The exact card is one fixed root, `daoyuan.core`; only it and
 * packages are nodes, whatever components a catalog frozen earlier still
 * lists. Project historical relations against the attempted card before
 * solving. I/O and schema decoding stay outside this function. The prepared
 * catalog shares its work across independent core-version attempts.
 */
export function prepareWorkshopCatalog(catalog: TrustedCatalogSnapshotDataV2) {
  const manifestsByVersion = new Map(catalog.cardManifests.map(manifest => [manifest.coreVersion, manifest]));
  const packagesById = new Map(catalog.packages.map(pkg => [pkg.id, pkg]));
  for (const id of packagesById.keys()) {
    if (isCardOwner(id)) throw new TypeError('An external package cannot claim a built-in ID');
  }
  const ranges: SolverContext['ranges'] = new Map();
  const releases = new WeakMap<SolverPackage, Candidate[]>();
  return {
    resolve(request: ResolverRequest): WorkshopResolution {
      return resolveRequest(
        request, manifestsByVersion.get(request.coreVersion), packagesById, ranges, releases, new WeakMap(),
      );
    },
  };
}

function resolveRequest(
  request: ResolverRequest,
  manifest: TrustedCardManifestV1 | undefined,
  packagesById: SolverContext['packagesById'],
  ranges: SolverContext['ranges'],
  sortedReleases: SolverContext['availableReleases'],
  relations: SolverContext['relations'],
): WorkshopResolution {
  if (!manifest) {
    return { response: failedResponse([{
      ...emptyIssueBase(`Core version ${request.coreVersion} is unsupported`),
      code: 'CORE_VERSION_UNSUPPORTED',
      coreVersion: request.coreVersion,
    }]), graph: null };
  }

  builtinDlcsForManifest(manifest.coreVersion, manifest.cardManifestHash);
  const bundles = cardDlcs(manifest.coreVersion);
  if (bundles.length) {
    const candidates = new Map(packagesById);
    for (const { packageId } of bundles) {
      candidates.set(packageId, {
        id: packageId,
        type: 'dlc',
        availability: 'available',
        releases: [{ ...builtinDlcNode(packageId, manifest.coreVersion), availability: 'available' }],
      });
    }
    packagesById = candidates;
  }
  const context: SolverContext = {
    ranges,
    availableReleases: sortedReleases,
    relations,
    request,
    manifest,
    packagesById,
    selectionsByPackageId: new Map([
      ...request.packages,
      ...request.candidateSelections,
    ].map(({ id, selection }) => [id, selection])),
    excludedPackageIds: new Set(request.excludedPackageIds),
  };

  const initial = initialState(context);
  if ('success' in initial) {
    return { response: failedResponse(initial.issues, manifest), graph: null };
  }

  initial.undo.length = 0;
  const result = search(context, initial);
  if (!result.success) {
    return { response: failedResponse(result.issues, manifest), graph: null };
  }

  return { response: resolvedResponse(context, result), graph: result.graph };
}
