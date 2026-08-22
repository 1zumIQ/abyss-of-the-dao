import semver from 'semver';

import { parseCardNameCoreVersion } from './card-name';
import type {
  FailedResponseDataV2,
  ResolverIssueV2,
  ResolverRequestDataV2,
  ResolverResponseDataV2,
  ResolvedResponseDataV2,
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
type RequestedPackage = ResolverRequestDataV2['packages'][number];
type PackageSelection = RequestedPackage['selection'];
type DependencyDeclaration = ResolverIssueV2['dependencyPath'][number];
type ResolvedPackage = ResolvedResponseDataV2['packages'][number];
type ResolvedPackageSelection = ResolvedPackage['selection'];

type SelectedPackage = Readonly<{
  package: TrustedPackageV2;
  release: TrustedPackageReleaseV2;
  selection: ResolvedPackageSelection;
}>;

type SolverContext = Readonly<{
  request: ResolverRequestDataV2;
  manifest: TrustedCardManifestV1;
  componentsById: ReadonlyMap<string, CardComponent>;
  packagesById: ReadonlyMap<string, TrustedPackageV2>;
  selectionsByPackageId: ReadonlyMap<string, PackageSelection>;
  excludedPackageIds: ReadonlySet<string>;
}>;

type SearchState = {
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
  | { success: false; issues: ResolverIssueV2[] };

type CandidateRejection = Readonly<{
  version: string;
  issues: ResolverIssueV2[];
}>;

const CORE_ID = 'daoyuan.core' as const;
const MAX_ISSUE_MESSAGE_LENGTH = 1_000;

const compareBinary = compareBinaryText;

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

function cloneState(state: SearchState): SearchState {
  return {
    selectedComponents: new Map(state.selectedComponents),
    expandedComponents: new Set(state.expandedComponents),
    selectedPackages: new Map(state.selectedPackages),
    pendingPackages: new Set(state.pendingPackages),
    constraints: new Map(
      [...state.constraints].map(([id, declarations]) => [id, [...declarations]]),
    ),
    dependencyPaths: new Map(
      [...state.dependencyPaths].map(([id, path]) => [id, [...path]]),
    ),
    declarationPaths: new Map(
      [...state.declarationPaths].map(([key, path]) => [key, [...path]]),
    ),
    decisionTrail: [...state.decisionTrail],
  };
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
  issues: readonly ResolverIssueV2[],
): Extract<SearchResult, { success: false }> {
  return { success: false, issues: [...issues] };
}

function stableIssues(issues: readonly ResolverIssueV2[]): ResolverIssueV2[] {
  const uniqueIssues = new Map<string, ResolverIssueV2>();
  for (const issue of issues) {
    uniqueIssues.set(JSON.stringify(issue), issue);
  }

  return [...uniqueIssues.values()].sort((left, right) => (
    compareBinary(left.code, right.code)
    || compareBinary(left.message, right.message)
    || compareBinary(JSON.stringify(left), JSON.stringify(right))
  ));
}

function sortedPackageVersions(packageRecord: TrustedPackageV2): string[] {
  return packageRecord.releases
    .filter(({ availability }) => availability === 'available')
    .map(({ version }) => version)
    .sort(semver.rcompare);
}

function addConstraint(
  state: SearchState,
  declaration: DependencyDeclaration,
  path: readonly DependencyDeclaration[],
) {
  const existing = state.constraints.get(declaration.targetId) ?? [];
  if (!existing.some((candidate) => compareDeclarations(candidate, declaration) === 0)) {
    state.constraints.set(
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
      && compareBinary(JSON.stringify(nextPath), JSON.stringify(existingPath)) < 0
    )
  ) {
    state.dependencyPaths.set(declaration.targetId, nextPath);
  }

  const declarationKey = JSON.stringify(declaration);
  const existingDeclarationPath = state.declarationPaths.get(declarationKey);
  if (
    existingDeclarationPath === undefined
    || nextPath.length < existingDeclarationPath.length
    || (
      nextPath.length === existingDeclarationPath.length
      && compareBinary(
        JSON.stringify(nextPath),
        JSON.stringify(existingDeclarationPath),
      ) < 0
    )
  ) {
    state.declarationPaths.set(declarationKey, nextPath);
  }
}

function pathForDeclaration(
  state: SearchState,
  declaration: DependencyDeclaration,
): readonly DependencyDeclaration[] {
  return state.declarationPaths.get(JSON.stringify(declaration)) ?? [declaration];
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
): ResolverIssueV2 {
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
): ResolverIssueV2 {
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
): ResolverIssueV2 {
  return {
    ...issueBase(
      state,
      `Dependency target ${declaration.targetId} is explicitly excluded`,
      pathForDeclaration(state, declaration),
    ),
    code: 'PACKAGE_EXCLUDED',
    packageId: declaration.targetId as ResolverRequestDataV2['excludedPackageIds'][number],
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
): ResolverIssueV2[] {
  const issues: ResolverIssueV2[] = [];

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
      if (!semver.satisfies(version, declaration.range)) {
        const packageRecord = context.packagesById.get(nodeId);
        const availableVersions = packageRecord?.availability === 'available'
          ? sortedPackageVersions(packageRecord)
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
): ResolverIssueV2[] {
  if (!state.selectedComponents.has(component.id)) {
    state.selectedComponents.set(component.id, component);
    state.dependencyPaths.set(component.id, [...path]);
  }

  if (state.expandedComponents.has(component.id)) {
    return [];
  }
  state.expandedComponents.add(component.id);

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
): ResolverIssueV2[] {
  const issues: ResolverIssueV2[] = [];
  const parentPath = state.dependencyPaths.get(declaredById) ?? [];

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
      if (!semver.satisfies(context.manifest.coreVersion, range)) {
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

    if (!state.selectedPackages.has(targetId)) {
      state.pendingPackages.add(targetId);
    }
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
): ResolverIssueV2[] {
  const nodes = selectedNodes(context, state);
  const byId = new Map(nodes.map((node) => [node.id, node]));
  const declarationsByPair = new Map<string, DependencyDeclaration[]>();

  for (const node of nodes) {
    for (const targetId of Object.keys(node.conflicts).sort(compareBinary)) {
      const target = byId.get(targetId);
      const range = node.conflicts[targetId];
      if (!target || range === undefined || !semver.satisfies(target.version, range)) {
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
  const conflicts = conflictIssues(context, state);
  if (conflicts.length > 0) {
    return failure(conflicts);
  }

  const analysis = analyzeSelectedDependencyGraph(graphNodes(context, state));
  const issues: ResolverIssueV2[] = [];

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
  state: SearchState,
  packageRecord: TrustedPackageV2,
  release: TrustedPackageReleaseV2,
): ResolverIssueV2[] {
  return constraintsFor(state, packageRecord.id)
    .filter((declaration) => !semver.satisfies(release.version, declaration.range))
    .map((declaration) => rangeIssue(
      state,
      declaration,
      sortedPackageVersions(packageRecord),
    ));
}

function noCompatibleIssue(
  state: SearchState,
  packageId: string,
): ResolverIssueV2 {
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
  packageRecord: TrustedPackageV2,
  requestedSelection: PackageSelection | undefined,
): TrustedPackageReleaseV2[] {
  if (requestedSelection?.kind === 'retain-exact') {
    return packageRecord.releases.filter(({ version, artifactSha256 }) => (
      version === requestedSelection.version
      && artifactSha256 === requestedSelection.artifactSha256
    ));
  }

  const sorted = [...packageRecord.releases]
    .filter(({ availability }) => availability === 'available')
    .sort((left, right) => semver.rcompare(left.version, right.version));
  if (requestedSelection?.kind !== 'pin') {
    return sorted;
  }
  return sorted.filter(({ version, artifactSha256 }) => (
    version === requestedSelection.version
    && artifactSha256 === requestedSelection.artifactSha256
  ));
}

function search(context: SolverContext, state: SearchState): SearchResult {
  const selectedConstraintIssues = validateSelectedConstraints(context, state);
  if (selectedConstraintIssues.length > 0) {
    return failure(selectedConstraintIssues);
  }

  const currentConflicts = conflictIssues(context, state);
  if (currentConflicts.length > 0) {
    return failure(currentConflicts);
  }

  const pendingId = [...state.pendingPackages]
    .filter((id) => !state.selectedPackages.has(id))
    .sort(compareBinary)[0];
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
      const preferred = context.componentsById.get(unresolvedPreference.preferredComponentId);
      if (!preferred) {
        return failure([{
          ...issueBase(
            state,
            `Replaceable CardComponent ${unresolvedPreference.preferredComponentId} is unavailable`,
          ),
          code: 'REPLACEABLE_COMPONENT_GROUP_INVALID',
          componentIds: unresolvedPreference.candidateComponentIds,
        }]);
      }
      const preferenceIssues = selectComponent(context, state, preferred, []);
      return preferenceIssues.length > 0
        ? failure(preferenceIssues)
        : search(context, state);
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

  const candidates = candidateReleases(packageRecord, requestedSelection);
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
  const allFailures: ResolverIssueV2[] = [];

  for (const release of candidates) {
    const constraintIssues = candidateConstraintIssues(state, packageRecord, release);
    if (constraintIssues.length > 0) {
      rejectedHigherCandidates.push({ version: release.version, issues: constraintIssues });
      allFailures.push(...constraintIssues);
      continue;
    }

    const nextState = cloneState(state);
    nextState.pendingPackages.delete(pendingId);
    nextState.selectedPackages.set(pendingId, {
      package: packageRecord,
      release,
      selection: selectionForCandidate(requestedSelection, rejectedHigherCandidates),
    });
    nextState.decisionTrail.push({ packageId: pendingId, version: release.version });

    const expansionIssues = expandDependencies(
      context,
      nextState,
      pendingId,
      release.dependencies,
    );
    const branch = expansionIssues.length > 0
      ? failure(expansionIssues)
      : search(context, nextState);

    if (branch.success) {
      const selected = branch.state.selectedPackages.get(pendingId);
      if (!selected) {
        throw new Error(`Resolved package ${pendingId} is missing from solver state`);
      }
      branch.state.selectedPackages.set(pendingId, {
        ...selected,
        selection: selectionForCandidate(requestedSelection, rejectedHigherCandidates),
      });
      return branch;
    }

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
): ResolverIssueV2 | null {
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
  coreVersion: string,
  left: CardComponent,
  right: CardComponent,
): boolean {
  const declaredConflict = left.conflicts[right.id];
  const reciprocalConflict = right.conflicts[left.id];
  return declaredConflict !== undefined
    && reciprocalConflict !== undefined
    && semver.satisfies(coreVersion, declaredConflict)
    && semver.satisfies(coreVersion, reciprocalConflict);
}

function replaceableComponentPreferenceIssues(
  context: SolverContext,
): ResolverIssueV2[] {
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
        || componentsConflictMutually(context.manifest.coreVersion, component, peer)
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
    .filter((issue): issue is ResolverIssueV2 => issue !== null);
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

  const componentIssues: ResolverIssueV2[] = [];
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
): ResolvedResponseDataV2 {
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
  issues: readonly ResolverIssueV2[],
  manifest?: TrustedCardManifestV1,
): FailedResponseDataV2 {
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
 * Resolves a decoded V2 installation request against a decoded, trusted immutable catalog
 * snapshot. I/O, persistence, and schema decoding remain outside this pure
 * deterministic domain function.
 */
export function resolveWorkshopConfiguration(
  request: ResolverRequestDataV2,
  catalog: TrustedCatalogSnapshotDataV2,
): ResolverResponseDataV2 {
  const manifestsByVersion = new Map(catalog.cardManifests.map((manifest) => (
    [manifest.coreVersion, manifest]
  )));
  let parsedCoreVersion: string | undefined;
  const parsed = parseCardNameCoreVersion(request.cardDataName, (coreVersion) => {
    parsedCoreVersion = coreVersion;
    return manifestsByVersion.has(coreVersion);
  });

  if (!parsed.success) {
    if (parsed.reason === 'unsupported_version' && parsedCoreVersion) {
      return failedResponse([{
        ...emptyIssueBase(`Core version ${parsedCoreVersion} is unsupported`),
        code: 'CORE_VERSION_UNSUPPORTED',
        coreVersion: parsedCoreVersion,
      }]);
    }
    return failedResponse([{
      ...emptyIssueBase(`Cannot recognize a supported DaoYuan version in the card name`),
      code: 'CARD_NAME_UNRECOGNIZED',
      cardDataName: request.cardDataName,
    }]);
  }

  const manifest = manifestsByVersion.get(parsed.coreVersion);
  if (!manifest) {
    return failedResponse([{
      ...emptyIssueBase(`Core version ${parsed.coreVersion} is unsupported`),
      code: 'CORE_VERSION_UNSUPPORTED',
      coreVersion: parsed.coreVersion,
    }]);
  }

  const context: SolverContext = {
    request,
    manifest,
    componentsById: new Map(manifest.components.map((component) => (
      [component.id, component]
    ))),
    packagesById: new Map(catalog.packages.map((packageRecord) => (
      [packageRecord.id, packageRecord]
    ))),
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

  const result = search(context, initial);
  if (!result.success) {
    return failedResponse(result.issues, manifest);
  }

  return resolvedResponse(context, result);
}
