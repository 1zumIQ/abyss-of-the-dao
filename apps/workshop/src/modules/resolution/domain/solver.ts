import semver from 'semver';

import { parseCardNameCoreVersion } from './card-name';
import type {
  FailedResponseDataV1,
  ResolverIssueV1,
  ResolverRequestDataV1,
  ResolverResponseDataV1,
  ResolvedResponseDataV1,
  SelectedNodeRefV1,
  TrustedCardManifestV1,
  TrustedCatalogSnapshotDataV1,
  TrustedCatalogSnapshotDataV2,
  TrustedPackageReleaseV2,
  TrustedPackageV2,
} from './contracts';
import {
  normalizeTrustedCatalogSnapshotData,
  ResolverVersion,
} from './contracts';
import {
  analyzeSelectedDependencyGraph,
  compareBinaryText,
  type SelectedDependencyDeclaration,
  type SelectedResolutionNode,
} from './graph';

type CardComponent = TrustedCardManifestV1['components'][number];
type AvailablePackage = Extract<TrustedPackageV2, { availability: 'available' }>;
type RequestedPackage = ResolverRequestDataV1['packages'][number];
type PackageSelection = RequestedPackage['selection'];
type DisabledPackageRequest = ResolverRequestDataV1['disabledPackages'][number];
type RequestedEntryPolicy = ResolverRequestDataV1['entryPolicies'][number];
type EntryPolicy = RequestedEntryPolicy['policy'];
type ResolutionNodeId = RequestedEntryPolicy['ownerId'];
type DependencyDeclaration = ResolverIssueV1['dependencyPath'][number];
type ResolvedPackage = ResolvedResponseDataV1['packages'][number];
type ResolvedPackageSelection = ResolvedPackage['selection'];
type EntryDefinition = Readonly<{
  entryId: string;
  kind: 'worldbook' | 'character' | 'regex';
  defaultEnabled: boolean;
}>;
type EntryStateMismatchReason = Extract<
  ResolverIssueV1,
  { code: 'ENTRY_STATE_MISMATCH' }
>['reason'];

type SelectedPackage = Readonly<{
  package: AvailablePackage;
  release: TrustedPackageReleaseV2;
  selection: ResolvedPackageSelection;
}>;

type SolverContext = Readonly<{
  request: ResolverRequestDataV1;
  manifest: TrustedCardManifestV1;
  componentsById: ReadonlyMap<string, CardComponent>;
  packagesById: ReadonlyMap<string, TrustedPackageV2>;
  selectionsByPackageId: ReadonlyMap<string, PackageSelection>;
  disabledComponentIds: ReadonlySet<string>;
  disabledPackagesById: ReadonlyMap<string, DisabledPackageRequest>;
}>;

type SearchState = {
  enabledComponents: Map<string, CardComponent>;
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
    enabledComponents: new Map(state.enabledComponents),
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
  issues: readonly ResolverIssueV1[],
): Extract<SearchResult, { success: false }> {
  return { success: false, issues: [...issues] };
}

function stableIssues(issues: readonly ResolverIssueV1[]): ResolverIssueV1[] {
  const uniqueIssues = new Map<string, ResolverIssueV1>();
  for (const issue of issues) {
    uniqueIssues.set(JSON.stringify(issue), issue);
  }

  return [...uniqueIssues.values()].sort((left, right) => (
    compareBinary(left.code, right.code)
    || compareBinary(left.message, right.message)
    || compareBinary(JSON.stringify(left), JSON.stringify(right))
  ));
}

function sortedPackageVersions(packageRecord: AvailablePackage): string[] {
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

function selectedVersion(state: SearchState, nodeId: string): string | null {
  const component = state.enabledComponents.get(nodeId);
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
    const version = state.enabledComponents.has(nodeId)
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

function enableComponent(
  context: SolverContext,
  state: SearchState,
  component: CardComponent,
  path: readonly DependencyDeclaration[],
): ResolverIssueV1[] {
  if (!state.enabledComponents.has(component.id)) {
    state.enabledComponents.set(component.id, component);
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
): ResolverIssueV1[] {
  const issues: ResolverIssueV1[] = [];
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

    if (context.disabledComponentIds.has(targetId)) {
      issues.push(entryStateMismatchIssue(
        state,
        targetId as ResolutionNodeId,
        'disabled_dependency_required',
        `Active dependency closure requires explicitly disabled CardComponent ${targetId}`,
        pathForDeclaration(state, declaration),
      ));
      continue;
    }

    const component = context.componentsById.get(targetId);
    if (component) {
      if (!semver.satisfies(context.manifest.coreVersion, range)) {
        issues.push(rangeIssue(state, declaration, [context.manifest.coreVersion]));
        continue;
      }
      issues.push(...enableComponent(
        context,
        state,
        component,
        state.dependencyPaths.get(targetId) ?? [...parentPath, declaration],
      ));
      continue;
    }

    if (context.disabledPackagesById.has(targetId)) {
      issues.push(entryStateMismatchIssue(
        state,
        targetId as ResolutionNodeId,
        'disabled_dependency_required',
        `Active dependency closure requires explicitly disabled package ${targetId}`,
        pathForDeclaration(state, declaration),
      ));
      continue;
    }

    const packageRecord = context.packagesById.get(targetId);
    if (!packageRecord || packageRecord.availability !== 'available') {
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
    ...[...state.enabledComponents.values()].map((component) => ({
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
    ...[...state.enabledComponents.values()].map((component) => ({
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
  state: SearchState,
  packageRecord: AvailablePackage,
  release: TrustedPackageReleaseV2,
): ResolverIssueV1[] {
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
  packageRecord: AvailablePackage,
  requestedSelection: PackageSelection | undefined,
): TrustedPackageReleaseV2[] {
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
    return validateCompleteGraph(context, state);
  }

  const packageRecord = context.packagesById.get(pendingId);
  if (!packageRecord || packageRecord.availability !== 'available') {
    const declaration = constraintsFor(state, pendingId)[0];
    if (declaration) {
      return failure([unavailableDependencyIssue(state, declaration)]);
    }
    return failure([noCompatibleIssue(state, pendingId)]);
  }

  const requestedSelection = context.selectionsByPackageId.get(pendingId);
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
    return failure([noCompatibleIssue(state, pendingId)]);
  }

  const rejectedHigherCandidates: CandidateRejection[] = [];
  const allFailures: ResolverIssueV1[] = [];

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
): ResolverIssueV1 | null {
  const selection = requestPackage.selection;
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
    enabledComponents: new Map(),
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
  const disabledRequiredComponentIssues = context.manifest.components
    .filter(({ id, required }) => required && context.disabledComponentIds.has(id))
    .map(({ id }) => entryStateMismatchIssue(
      state,
      id,
      'disabled_dependency_required',
      `Required CardComponent ${id} is explicitly disabled`,
      [],
    ));
  if (requestedIssues.length > 0 || disabledRequiredComponentIssues.length > 0) {
    return failure(stableIssues([
      ...requestedIssues,
      ...disabledRequiredComponentIssues,
    ]));
  }

  const componentIds = new Set<string>([
    CORE_ID,
    ...context.request.enabledComponentIds,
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
    componentIssues.push(...enableComponent(context, state, component, []));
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
  return state.enabledComponents.has(id)
    ? { kind: 'component', id: id as CardComponent['id'] }
    : { kind: 'package', id: id as AvailablePackage['id'] };
}

function explicitEntryPolicyOwnerIds(context: SolverContext): Set<string> {
  return new Set([
    ...context.request.enabledComponentIds,
    ...context.request.packages.map(({ id }) => id),
  ]);
}

function selectedEntryPolicyOwnerIds(state: SearchState): Set<string> {
  return new Set([
    ...state.enabledComponents.keys(),
    ...state.selectedPackages.keys(),
  ]);
}

function entryStateMismatchIssue(
  state: SearchState,
  ownerId: ResolutionNodeId,
  reason: EntryStateMismatchReason,
  message: string,
  dependencyPath: readonly DependencyDeclaration[] = (
    state.dependencyPaths.get(ownerId) ?? []
  ),
): ResolverIssueV1 {
  return {
    ...issueBase(
      state,
      message,
      dependencyPath,
    ),
    code: 'ENTRY_STATE_MISMATCH',
    ownerId,
    reason,
  };
}

function hasExactEntrySet(
  entries: readonly { entryId: string }[],
  definitions: readonly EntryDefinition[],
): boolean {
  if (entries.length !== definitions.length) {
    return false;
  }

  const entryIds = entries.map(({ entryId }) => entryId).sort(compareBinary);
  const definitionIds = definitions.map(({ entryId }) => entryId).sort(compareBinary);
  return entryIds.every((entryId, index) => entryId === definitionIds[index]);
}

function validatePreserveCurrentPolicy(
  context: SolverContext,
  state: SearchState,
  ownerId: ResolutionNodeId,
  policy: Extract<EntryPolicy, { kind: 'preserve-current' }>,
): ResolverIssueV1[] {
  const issues: ResolverIssueV1[] = [];
  const component = context.componentsById.get(ownerId);
  const selectedPackage = state.selectedPackages.get(ownerId);
  const definitions = component?.entries ?? selectedPackage?.release.entries;

  const sourceMatches = component
    ? policy.source.kind === 'component'
      && policy.source.coreVersion === context.manifest.coreVersion
      && policy.source.cardManifestHash === context.manifest.cardManifestHash
    : selectedPackage
      ? policy.source.kind === 'package'
        && policy.source.version === selectedPackage.release.version
        && policy.source.artifactSha256 === selectedPackage.release.artifactSha256
      : false;
  if (!sourceMatches) {
    issues.push(entryStateMismatchIssue(
      state,
      ownerId,
      'source_mismatch',
      `Entry state source does not match the selected immutable source for ${ownerId}`,
    ));
  }

  if (!definitions || !hasExactEntrySet(policy.entries, definitions)) {
    issues.push(entryStateMismatchIssue(
      state,
      ownerId,
      'entry_set_mismatch',
      `Entry states do not exactly cover the selected source for ${ownerId}`,
    ));
  }

  return issues;
}

function validatePackageMigrationPolicy(
  context: SolverContext,
  state: SearchState,
  ownerId: ResolutionNodeId,
  policy: Extract<EntryPolicy, { kind: 'migrate-package-release' }>,
): ResolverIssueV1[] {
  if (context.componentsById.has(ownerId)) {
    return [entryStateMismatchIssue(
      state,
      ownerId,
      'policy_not_applicable',
      `Package release migration cannot be applied to CardComponent ${ownerId}`,
    )];
  }

  const selectedPackage = state.selectedPackages.get(ownerId);
  const sourceRelease = selectedPackage?.package.releases.find(({ version, artifactSha256 }) => (
    version === policy.fromVersion
    && artifactSha256 === policy.fromArtifactSha256
  ));
  if (!selectedPackage || !sourceRelease) {
    return [entryStateMismatchIssue(
      state,
      ownerId,
      'migration_source_unavailable',
      `Migration source release is unavailable for ${ownerId}`,
    )];
  }

  if (!semver.gt(selectedPackage.release.version, policy.fromVersion)) {
    return [entryStateMismatchIssue(
      state,
      ownerId,
      'migration_target_not_newer',
      `Migration target must be newer than ${ownerId}@${policy.fromVersion}`,
    )];
  }

  return hasExactEntrySet(policy.entries, sourceRelease.entries)
    ? []
    : [entryStateMismatchIssue(
        state,
        ownerId,
        'entry_set_mismatch',
        `Entry states do not exactly cover the migration source for ${ownerId}`,
      )];
}

function disabledPackageSource(
  context: SolverContext,
  disabledPackage: DisabledPackageRequest,
): Readonly<{
  package: TrustedPackageV2;
  release: TrustedPackageReleaseV2;
}> | null {
  const packageRecord = context.packagesById.get(disabledPackage.id);
  if (
    packageRecord?.availability === 'unavailable'
    && packageRecord.reason === 'not_published'
  ) {
    return null;
  }
  const release = packageRecord?.releases.find(({ version, artifactSha256 }) => (
    version === disabledPackage.version
    && artifactSha256 === disabledPackage.artifactSha256
  ));
  return packageRecord && release ? { package: packageRecord, release } : null;
}

function validateDisabledPackages(
  context: SolverContext,
  state: SearchState,
): ResolverIssueV1[] {
  return [...context.request.disabledPackages]
    .sort((left, right) => compareBinary(left.id, right.id))
    .flatMap((disabledPackage) => disabledPackageSource(context, disabledPackage)
      ? []
      : [entryStateMismatchIssue(
          state,
          disabledPackage.id,
          'disabled_source_unavailable',
          `Disabled package source is unavailable for ${disabledPackage.id}`,
        )]);
}

function validateEntryPolicies(
  context: SolverContext,
  state: SearchState,
): ResolverIssueV1[] {
  const expectedOwnerIds = explicitEntryPolicyOwnerIds(context);
  const selectedOwnerIds = selectedEntryPolicyOwnerIds(state);
  const policies = new Map(context.request.entryPolicies.map(({ ownerId, policy }) => (
    [ownerId, policy]
  )));
  const issues: ResolverIssueV1[] = validateDisabledPackages(context, state);

  for (const ownerId of [...expectedOwnerIds].sort(compareBinary)) {
    if (!policies.has(ownerId)) {
      issues.push(entryStateMismatchIssue(
        state,
        ownerId as ResolutionNodeId,
        'missing_policy',
        `Explicitly enabled owner ${ownerId} must declare an entry transition policy`,
      ));
    }
  }

  for (const { ownerId, policy } of [...context.request.entryPolicies]
    .sort((left, right) => compareBinary(left.ownerId, right.ownerId))) {
    if (!selectedOwnerIds.has(ownerId)) {
      issues.push(entryStateMismatchIssue(
        state,
        ownerId,
        'unexpected_policy',
        `Entry transition policy is outside the final dependency graph for ${ownerId}`,
      ));
      continue;
    }

    if (policy.kind === 'preserve-current') {
      issues.push(...validatePreserveCurrentPolicy(context, state, ownerId, policy));
    } else if (policy.kind === 'migrate-package-release') {
      issues.push(...validatePackageMigrationPolicy(context, state, ownerId, policy));
    }
  }

  return stableIssues(issues);
}

function resolvedEntryStates(
  context: SolverContext,
  state: SearchState,
): ResolvedResponseDataV1['entryStates'] {
  const policies = new Map(context.request.entryPolicies.map(({ ownerId, policy }) => (
    [ownerId, policy]
  )));
  const entries: ResolvedResponseDataV1['entryStates'] = [];

  const addEntries = (
    owner: SelectedNodeRefV1,
    definitions: readonly EntryDefinition[],
    ownerEnabled: boolean,
  ) => {
    const policy = policies.get(owner.id);
    const carried = policy?.kind === 'preserve-current'
      || policy?.kind === 'migrate-package-release'
      ? new Map(policy.entries.map(({ entryId, enabled }) => [entryId, enabled]))
      : new Map<string, boolean>();
    for (const definition of definitions) {
      entries.push({
        owner,
        entryId: definition.entryId,
        kind: definition.kind,
        enabled: ownerEnabled
          ? carried.get(definition.entryId) ?? definition.defaultEnabled
          : false,
      });
    }
  };

  for (const component of [...context.manifest.components]
    .sort((left, right) => compareBinary(left.id, right.id))) {
    addEntries(
      { kind: 'component', id: component.id },
      component.entries,
      state.enabledComponents.has(component.id),
    );
  }
  for (const [id, selected] of [...state.selectedPackages]
    .sort(([left], [right]) => compareBinary(left, right))) {
    addEntries(
      { kind: 'package', id: id as AvailablePackage['id'] },
      selected.release.entries,
      true,
    );
  }
  for (const disabledPackage of [...context.request.disabledPackages]
    .sort((left, right) => compareBinary(left.id, right.id))) {
    const source = disabledPackageSource(context, disabledPackage);
    if (source) {
      addEntries(
        { kind: 'package', id: disabledPackage.id },
        source.release.entries,
        false,
      );
    }
  }

  return entries.sort((left, right) => (
    compareBinary(left.owner.kind, right.owner.kind)
    || compareBinary(left.owner.id, right.owner.id)
    || compareBinary(left.entryId, right.entryId)
  ));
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
    components: [...context.manifest.components]
      .sort((left, right) => compareBinary(left.id, right.id))
      .map((component) => ({
        id: component.id,
        required: component.required,
        enabled: state.enabledComponents.has(component.id),
        effectiveVersion: context.manifest.coreVersion,
      })),
    packages: [...state.selectedPackages.entries()]
      .sort(([left], [right]) => compareBinary(left, right))
      .map(([id, selected]) => ({
        id: id as AvailablePackage['id'],
        type: selected.package.type,
        version: selected.release.version,
        artifactSha256: selected.release.artifactSha256,
        blobIds: [...selected.release.blobIds].sort(compareBinary),
        selection: selected.selection,
      })),
    disabledPackages: [...context.request.disabledPackages]
      .sort((left, right) => compareBinary(left.id, right.id))
      .map((disabledPackage) => {
        const source = disabledPackageSource(context, disabledPackage);
        if (!source) {
          throw new Error(`Disabled package source is missing for ${disabledPackage.id}`);
        }
        return {
          id: disabledPackage.id,
          type: source.package.type,
          version: source.release.version,
          artifactSha256: source.release.artifactSha256,
          blobIds: [...source.release.blobIds].sort(compareBinary),
        };
      }),
    entryStates: resolvedEntryStates(context, state),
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
 * Resolves a decoded V1 request against a decoded, trusted immutable catalog
 * snapshot. I/O, persistence, and schema decoding remain outside this pure
 * deterministic domain function.
 */
export function resolveWorkshopConfiguration(
  request: ResolverRequestDataV1,
  snapshot: TrustedCatalogSnapshotDataV1 | TrustedCatalogSnapshotDataV2,
): ResolverResponseDataV1 {
  const catalog = normalizeTrustedCatalogSnapshotData(snapshot);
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
    disabledComponentIds: new Set(request.disabledComponentIds),
    disabledPackagesById: new Map(request.disabledPackages.map((disabledPackage) => (
      [disabledPackage.id, disabledPackage]
    ))),
  };

  const initial = initialState(context);
  if ('success' in initial) {
    return failedResponse(initial.issues, manifest);
  }

  const result = search(context, initial);
  if (!result.success) {
    return failedResponse(result.issues, manifest);
  }

  const entryPolicyIssues = validateEntryPolicies(context, result.state);
  return entryPolicyIssues.length > 0
    ? failedResponse(entryPolicyIssues, manifest)
    : resolvedResponse(context, result);
}
