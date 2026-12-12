import semver from 'semver';

import type {
  FailedResponseDataV1,
  ResolverIssueV1,
  ResolverRequestDataV1,
  ResolverResponseDataV1,
  ResolvedResponseDataV1,
  SelectedNodeRefV1,
  TrustedCardManifestV1,
  TrustedCatalogSnapshotDataV2,
  TrustedPackageReleaseV2,
  TrustedPackageV2,
} from './contracts';
import { ResolverVersion } from './contracts';
import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  type SelectedDependencyDeclaration,
  type SelectedResolutionNode,
} from './graph';

type CardComponent = TrustedCardManifestV1['components'][number];
type RequestedPackage = ResolverRequestDataV1['packages'][number];
type PackageSelection = RequestedPackage['selection'];
type DependencyDeclaration = ResolverIssueV1['dependencyPath'][number];
type ResolvedPackage = ResolvedResponseDataV1['packages'][number];
type ResolvedPackageSelection = ResolvedPackage['selection'];

type SelectedPackage = Readonly<{
  package: TrustedPackageV2;
  release: TrustedPackageReleaseV2;
  selection: ResolvedPackageSelection;
}>;

type SolverContext = Readonly<{
  request: ResolverRequestDataV1;
  manifest: TrustedCardManifestV1;
  ranges: Map<string, { parsed: semver.Range; versions: Map<string, boolean> }>;
  availableReleases: Map<string, TrustedPackageReleaseV2[]>;
  componentsById: ReadonlyMap<string, CardComponent>;
  packagesById: ReadonlyMap<string, TrustedPackageV2>;
  selectionsByPackageId: ReadonlyMap<string, PackageSelection>;
  excludedPackageIds: ReadonlySet<string>;
}>;

type SearchState = {
  undo: (() => void)[];
  hasConflicts: boolean;
  selectedComponents: Map<string, CardComponent>;
  expandedComponents: Set<string>;
  selectedPackages: Map<string, SelectedPackage>;
  pendingPackages: Set<string>;
  constraints: Map<string, DependencyDeclaration[]>;
  dependencyPaths: Map<string, DependencyDeclaration[]>;
  declarationPaths: Map<string, DependencyDeclaration[]>;
  decisionTrail: Array<{ packageId: string; version: string }>;
};

type SearchResult =
  | { success: true; state: SearchState; loadOrder: readonly string[] }
  | { success: false; issues: ResolverIssueV1[] };

type CandidateRejection = Readonly<{
  version: string;
  issues: ResolverIssueV1[];
}>;

const CORE_ID = 'daoyuan.core' as const;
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

  let prefix = message.slice(0, MAX_ISSUE_MESSAGE_LENGTH - 3);
  const lastCodeUnit = prefix.charCodeAt(prefix.length - 1);
  if (lastCodeUnit >= 0xd800 && lastCodeUnit <= 0xdbff) {
    prefix = prefix.slice(0, -1);
  }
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
  issues: readonly ResolverIssueV1[],
): Extract<SearchResult, { success: false }> {
  return { success: false, issues: [...issues] };
}

// issueBase serializes message, decisionTrail, then dependencyPath. Most diagnostic
// ties diverge in a branch decision. Compare that prefix before encoding the rest.
function compareIssueTrails(a: ResolverIssueV1, b: ResolverIssueV1): number {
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

function stableIssues(issues: readonly ResolverIssueV1[]): ResolverIssueV1[] {
  if (issues.length < 2) return [...issues];
  const sorted = [...issues].sort((a, b) => compareBinary(a.code, b.code)
    || compareBinary(a.message, b.message) || compareIssueTrails(a, b));
  const result: ResolverIssueV1[] = [];
  for (let i = 0; i < sorted.length;) {
    const first = sorted[i]!;
    let end = i + 1;
    while (end < sorted.length && sorted[end]!.code === first.code && sorted[end]!.message === first.message
      && compareIssueTrails(first, sorted[end]!) === 0) end++;
    if (end === i + 1) result.push(first);
    else {
      const unique = new Map<string, ResolverIssueV1>();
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

function availableReleases(context: SolverContext, pkg: TrustedPackageV2) {
  let releases = context.availableReleases.get(pkg.id);
  if (!releases) {
    releases = pkg.releases.filter(({ availability }) => availability === 'available')
      .sort((left, right) => semver.rcompare(left.version, right.version));
    context.availableReleases.set(pkg.id, releases);
  }
  return releases;
}

function satisfies(context: SolverContext, version: string, range: string): boolean {
  let entry = context.ranges.get(range);
  if (!entry) {
    try { entry = { parsed: new semver.Range(range), versions: new Map() }; } catch { return false; }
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
): ResolverIssueV1 {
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
): ResolverIssueV1 {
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
): ResolverIssueV1 {
  return {
    ...issueBase(
      state,
      `Dependency target ${declaration.targetId} is explicitly excluded`,
      pathForDeclaration(state, declaration),
    ),
    code: 'PACKAGE_EXCLUDED',
    packageId: declaration.targetId as ResolverRequestDataV1['excludedPackageIds'][number],
    declaration,
  };
}

function selectedVersion(state: SearchState, nodeId: string): string | null {
  const component = state.selectedComponents.get(nodeId);
  if (component) {
    return null;
  }
  return state.selectedPackages.get(nodeId)?.release.version ?? null;
}

function validateSelectedConstraints(
  context: SolverContext,
  state: SearchState,
): ResolverIssueV1[] {
  const issues: ResolverIssueV1[] = [];

  for (const [nodeId, declarations] of [...state.constraints].sort(([left], [right]) => (
    compareBinary(left, right)
  ))) {
    const version = state.selectedComponents.has(nodeId)
      ? context.manifest.coreVersion
      : selectedVersion(state, nodeId);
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

function selectComponent(
  context: SolverContext,
  state: SearchState,
  component: CardComponent,
  path: readonly DependencyDeclaration[],
): ResolverIssueV1[] {
  if (!state.selectedComponents.has(component.id)) {
    const previousConflicts = state.hasConflicts;
    state.undo.push(() => { state.hasConflicts = previousConflicts; });
    setBranchValue(state, state.selectedComponents, component.id, component);
    state.hasConflicts ||= Object.keys(component.conflicts).length > 0;
    setBranchValue(state, state.dependencyPaths, component.id, [...path]);
  }

  if (state.expandedComponents.has(component.id)) {
    return [];
  }
  state.expandedComponents.add(component.id);
  state.undo.push(() => { state.expandedComponents.delete(component.id); });

  return expandDependencies(
    context,
    state,
    component.id,
    component.dependencies,
  );
}

function expandDependencies(
  context: SolverContext,
  state: SearchState,
  declaredById: string,
  dependencies: Readonly<Record<string, string>>,
  parentConstraintsValid = false,
): ResolverIssueV1[] {
  const issues: ResolverIssueV1[] = [];
  const parentPath = state.dependencyPaths.get(declaredById) ?? [];
  const broken: DependencyDeclaration[] = [];
  const previousComponentCount = state.expandedComponents.size;

  for (const targetId of Object.keys(dependencies).sort(compareBinary)) {
    const range = dependencies[targetId];
    if (range === undefined) {
      continue;
    }
    const declaration: DependencyDeclaration = {
      declaredById,
      targetId,
      range,
    };
    addConstraint(state, declaration, parentPath);

    const component = context.componentsById.get(targetId);
    if (component) {
      if (!satisfies(context, context.manifest.coreVersion, range)) {
        issues.push(rangeIssue(state, declaration, [context.manifest.coreVersion]));
        continue;
      }
      issues.push(...selectComponent(
        context,
        state,
        component,
        state.dependencyPaths.get(targetId) ?? [...parentPath, declaration],
      ));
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
  // Component ranges were checked above and candidate ranges before selection.
  // Recover the complete historical diagnostics if a new edge breaks the graph.
  if (!broken.length && !issues.length) return [];
  if (parentConstraintsValid && !issues.length && previousComponentCount === state.expandedComponents.size) {
    // No recursive component expansion or missing target. Only these new
    // declarations can invalidate previously selected versions.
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
  conflicts: Readonly<Record<string, string>>;
}> {
  return [
    ...[...state.selectedComponents.values()].map((component) => ({
      id: component.id,
      version: context.manifest.coreVersion,
      conflicts: component.conflicts,
    })),
    ...[...state.selectedPackages.entries()].map(([id, selected]) => ({
      id,
      version: selected.release.version,
      conflicts: selected.release.conflicts,
    })),
  ].sort((left, right) => compareBinary(left.id, right.id));
}

function conflictIssues(
  context: SolverContext,
  state: SearchState,
): ResolverIssueV1[] {
  if (!state.hasConflicts) return [];
  const nodes = selectedNodes(context, state);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const declarationsByPair = new Map<string, DependencyDeclaration[]>();

  for (const node of nodes) {
    for (const targetId of Object.keys(node.conflicts).sort(compareBinary)) {
      const target = byId.get(targetId);
      const range = node.conflicts[targetId];
      if (!target || range === undefined || !satisfies(context, target.version, range)) {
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
    ...[...state.selectedComponents.values()].map((component) => ({
      id: component.id,
      kind: 'component' as const,
      version: context.manifest.coreVersion,
      dependencies: component.dependencies,
      conflicts: component.conflicts,
    })),
    ...[...state.selectedPackages.entries()].map(([id, selected]) => ({
      id,
      kind: selected.package.type,
      version: selected.release.version,
      dependencies: selected.release.dependencies,
      conflicts: selected.release.conflicts,
    })),
  ];
}

function toDependencyDeclaration(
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
  const analysis = analyzeSelectedDependencyGraph(graphNodes(context, state));
  const issues: ResolverIssueV1[] = [];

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
        `${node.id} cannot reach ${CORE_ID}`,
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
      nodeId: CORE_ID,
    }]));
  }

  return { success: true, state, loadOrder: analysis.loadOrder };
}

function candidateConstraintIssues(
  context: SolverContext,
  state: SearchState,
  packageRecord: TrustedPackageV2,
  release: TrustedPackageReleaseV2,
): ResolverIssueV1[] {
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
): ResolverIssueV1 {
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
  packageRecord: TrustedPackageV2,
  requestedSelection: PackageSelection | undefined,
): TrustedPackageReleaseV2[] {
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
    const unresolvedPreference = [...context.request.replaceableComponentPreferences]
      .sort((left, right) => compareBinary(
        left.preferredComponentId,
        right.preferredComponentId,
      ))
      .find(({ candidateComponentIds }) => !candidateComponentIds.some((id) => (
        state.selectedComponents.has(id)
      )));
    if (unresolvedPreference) {
      const candidates = [
        unresolvedPreference.preferredComponentId,
        ...unresolvedPreference.candidateComponentIds
          .filter((id) => id !== unresolvedPreference.preferredComponentId)
          .sort(compareBinary),
      ];
      const failures: ResolverIssueV1[] = [];
      for (const id of candidates) {
        // Initial admission verifies that every candidate exists and the group
        // is mutually exclusive. Failed candidates must not pollute the next branch.
        const component = context.componentsById.get(id)!;
        const checkpoint = state.undo.length;
        const issues = selectComponent(context, state, component, []);
        const branch = issues.length > 0 ? failure(issues) : search(context, state);
        if (branch.success) return branch;
        rollback(state, checkpoint);
        failures.push(...branch.issues);
      }
      return failure(stableIssues(failures));
    }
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
  const allFailures: ResolverIssueV1[] = [];

  for (const release of candidates) {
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
    state.hasConflicts ||= Object.keys(release.conflicts).length > 0;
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
      release.dependencies,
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

  return failure(stableIssues([
    noCompatibleIssue(state, pendingId),
    ...allFailures,
  ]));
}

function requestedPackageIssue(
  requestPackage: RequestedPackage,
  packageRecord: TrustedPackageV2 | undefined,
): ResolverIssueV1 | null {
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

function componentsConflictMutually(
  context: SolverContext,
  coreVersion: string,
  left: CardComponent,
  right: CardComponent,
): boolean {
  const declaredConflict = left.conflicts[right.id];
  const reciprocalConflict = right.conflicts[left.id];
  return declaredConflict !== undefined
    && reciprocalConflict !== undefined
    && satisfies(context, coreVersion, declaredConflict)
    && satisfies(context, coreVersion, reciprocalConflict);
}

function replaceableComponentPreferenceIssues(
  context: SolverContext,
): ResolverIssueV1[] {
  return context.request.replaceableComponentPreferences.flatMap((preference) => {
    const components = preference.candidateComponentIds.map((id) => (
      context.componentsById.get(id)
    ));
    const complete = components.every((component): component is CardComponent => (
      component !== undefined && !component.required
    ));
    const mutuallyExclusive = complete && components.every((component, index) => (
      components.every((peer, peerIndex) => (
        peerIndex === index
        || componentsConflictMutually(context, context.manifest.coreVersion, component, peer)
      ))
    ));
    if (complete && mutuallyExclusive) {
      return [];
    }
    return [{
      ...emptyIssueBase(
        `Replaceable CardComponent group is not a complete mutually exclusive manifest group`,
      ),
      code: 'REPLACEABLE_COMPONENT_GROUP_INVALID' as const,
      componentIds: preference.candidateComponentIds,
    }];
  });
}

function initialState(
  context: SolverContext,
): Extract<SearchResult, { success: false }> | SearchState {
  const state: SearchState = {
    undo: [],
    hasConflicts: false,
    selectedComponents: new Map(),
    expandedComponents: new Set(),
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
    .filter((issue): issue is ResolverIssueV1 => issue !== null);
  const preferenceIssues = replaceableComponentPreferenceIssues(context);
  if (requestedIssues.length > 0 || preferenceIssues.length > 0) {
    return failure(stableIssues([
      ...requestedIssues,
      ...preferenceIssues,
    ]));
  }

  const componentIds = new Set<string>([
    CORE_ID,
    ...context.request.retainedComponentIds,
    ...context.manifest.components
      .filter(({ required }) => required)
      .map(({ id }) => id),
  ]);

  const componentIssues: ResolverIssueV1[] = [];
  for (const componentId of [...componentIds].sort(compareBinary)) {
    const component = context.componentsById.get(componentId);
    if (!component) {
      const declaration: DependencyDeclaration = {
        declaredById: CORE_ID,
        targetId: componentId,
        range: context.manifest.coreVersion,
      };
      addConstraint(state, declaration, []);
      componentIssues.push(unavailableDependencyIssue(state, declaration));
      continue;
    }
    componentIssues.push(...selectComponent(context, state, component, []));
  }
  if (componentIssues.length > 0) {
    return failure(stableIssues(componentIssues));
  }

  for (const requestedPackage of context.request.packages) {
    state.pendingPackages.add(requestedPackage.id);
    state.dependencyPaths.set(requestedPackage.id, []);
  }

  return state;
}

function selectedNodeRef(
  state: SearchState,
  id: string,
): SelectedNodeRefV1 {
  return state.selectedComponents.has(id)
    ? { kind: 'component', id: id as CardComponent['id'] }
    : { kind: 'package', id: id as TrustedPackageV2['id'] };
}

function resolvedResponse(
  context: SolverContext,
  result: Extract<SearchResult, { success: true }>,
): ResolvedResponseDataV1 {
  const { state } = result;
  return {
    status: 'resolved',
    resolverVersion: ResolverVersion,
    core: {
      id: CORE_ID,
      version: context.manifest.coreVersion,
      cardManifestHash: context.manifest.cardManifestHash,
    },
    components: [...state.selectedComponents.values()]
      .sort((left, right) => compareBinary(left.id, right.id))
      .map((component) => ({
        id: component.id,
        required: component.required,
        effectiveVersion: context.manifest.coreVersion,
      })),
    packages: [...state.selectedPackages.entries()]
      .sort(([left], [right]) => compareBinary(left, right))
      .map(([id, selected]) => ({
        id: id as TrustedPackageV2['id'],
        type: selected.package.type,
        version: selected.release.version,
        artifactSha256: selected.release.artifactSha256,
        blobIds: [...selected.release.blobIds].sort(compareBinary),
        selection: selected.selection,
      })),
    loadOrder: result.loadOrder.map((id) => selectedNodeRef(state, id)),
  };
}

function failedResponse(
  issues: readonly ResolverIssueV1[],
  manifest?: TrustedCardManifestV1,
): FailedResponseDataV1 {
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
 * Resolves a decoded V1 installation request against a decoded, trusted immutable catalog
 * snapshot. I/O, persistence, and schema decoding remain outside this pure
 * deterministic domain function.
 */
export function resolveWorkshopConfiguration(
  request: ResolverRequestDataV1,
  catalog: TrustedCatalogSnapshotDataV2,
): ResolverResponseDataV1 {
  return prepareWorkshopCatalog(catalog).resolve(request);
}

/** Per-catalog work shared across independent core-version attempts. */
export function prepareWorkshopCatalog(catalog: TrustedCatalogSnapshotDataV2) {
  const manifestsByVersion = new Map(catalog.cardManifests.map(manifest => [manifest.coreVersion, manifest]));
  const packagesById = new Map(catalog.packages.map(pkg => [pkg.id, pkg]));
  const ranges: SolverContext['ranges'] = new Map();
  const releases = new Map<string, TrustedPackageReleaseV2[]>();
  return {
    packagesById,
    resolve(request: ResolverRequestDataV1): ResolverResponseDataV1 {
      return resolveRequest(request, manifestsByVersion.get(request.coreVersion), packagesById, ranges, releases);
    },
  };
}

function resolveRequest(
  request: ResolverRequestDataV1,
  manifest: TrustedCardManifestV1 | undefined,
  packagesById: SolverContext['packagesById'],
  ranges: SolverContext['ranges'],
  sortedReleases: SolverContext['availableReleases'],
): ResolverResponseDataV1 {
  if (!manifest) {
    return failedResponse([{
      ...emptyIssueBase(`Core version ${request.coreVersion} is unsupported`),
      code: 'CORE_VERSION_UNSUPPORTED',
      coreVersion: request.coreVersion,
    }]);
  }

  const context: SolverContext = {
    ranges,
    availableReleases: sortedReleases,
    request,
    manifest,
    componentsById: new Map(manifest.components.map((component) => (
      [component.id, component]
    ))),
    packagesById,
    selectionsByPackageId: new Map([
      ...request.packages,
      ...request.candidateSelections,
    ].map(({ id, selection }) => [id, selection])),
    excludedPackageIds: new Set(request.excludedPackageIds),
  };

  const initial = initialState(context);
  if ('success' in initial) {
    return failedResponse(initial.issues, manifest);
  }

  initial.undo.length = 0;
  const result = search(context, initial);
  if (!result.success) {
    return failedResponse(result.issues, manifest);
  }

  return resolvedResponse(context, result);
}
