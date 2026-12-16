import { workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  analyzeLocalPreviewHistoricalRelationsV1,
  createLocalPreviewDiffV1,
  type LocalPreviewDiffV1,
} from '@daoyuan/previewer/domain';
import {
  createLocalPreviewProposalStateV1,
  localPreviewProposalVisibleStateEqualV1,
  rebaseLocalPreviewExactReleaseV1,
  type LocalPreviewProposalStateV1,
  type LocalPreviewProposedPackageV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualPackageV1,
  type LocalPreviewActualStateV1,
} from '@daoyuan/previewer/domain/actual-state';
import {
  evaluateLocalPreviewVerdictV1,
  isLocalPreviewRepairAvailableV1,
  isLocalPreviewVerdictApplicableV1,
  localPreviewReplacementCheckDiagnosticsV1,
  type LocalPreviewVerdictDiagnosticCode,
  type LocalPreviewVerdictResultV1,
} from '@daoyuan/previewer/domain/verdict';
import {
  hasLocalPreviewPackageWorkspaceChangesV1,
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  isLocalSnapshotCoverageComplete,
  resolveLocalEntryEffectiveEnabledV1,
  type LocalExecutionGatesV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import {
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { type LocalPreviewResolutionReasonV1 } from '@daoyuan/previewer/domain/resolution-reason';
import { localPreviewInstallableAddedEntriesV1 } from '@daoyuan/previewer/domain/release-entries';
import type { LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';

import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import {
  localPreviewProjectionSchemaV1,
  type LocalPreviewPackageSelectionViewModelV1,
  type LocalPreviewProjectionV1,
  type LocalPreviewTavernApplyCapabilityV1,
} from './contracts';
import {
  createLocalPreviewDiagnosticOverlayViewModelV1,
  type LocalPreviewDiagnosticEvidenceV1,
} from './diagnostic-overlay';
import {
  presentLocalPreviewIneligibleReleases,
  presentLocalPreviewReplacementDetails,
  presentLocalPreviewTavernApplyEvidence,
  presentLocalPreviewTavernApplyRejection,
  type LocalPreviewDiagnosticDetailV1,
} from './diagnostic-subjects';
import {
  createLocalPreviewGraphViewModelV1,
  type LocalPreviewGraphViewModelV1,
} from './graph';
import {
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeId,
  localPreviewViewModelRelationTargetKind,
  uniqueSortedViewModelText,
} from './shared';
import type {
  LocalPreviewClosureUsageV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import type {
  LocalPreviewTavernApplyRejectionV1,
} from '@daoyuan/previewer/domain/tavern-apply-rejection';

import { assertLocalPreviewViewModelProfileV1 } from './profile';
import {
  createLocalPreviewResolutionExplanationsV1,
  type LocalPreviewResolutionExplanationV1,
} from './resolution-explanations';
import { createLocalPreviewUnifiedDiffViewModelV1 } from './unified-diff';

export {
  createEmptyLocalPreviewProjectionV1,
} from './empty-projection';

type LocalPreviewDirectPackageIntentV1 =
  | Readonly<{ operation: 'add-unlocked'; version: null }>
  | Readonly<{ operation: 'pin'; version: string }>
  | Readonly<{ operation: 'remove'; version: null }>;

type LocalPreviewProjectionInputV1 = Readonly<{
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
  actual: LocalPreviewActualStateV1 | null;
  /** Worker-owned direct edits; omitted before actual-state verification. */
  proposalState?: LocalPreviewProposalStateV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
  packageIntents: ReadonlyMap<string, LocalPreviewDirectPackageIntentV1>;
  sessionRevision: number;
  checking: boolean;
  readOnly: boolean;
  /** Null for ordinary files; an empty array is a real uninstalled Tavern capture. */
  tavernInstallationPackageIds: readonly string[] | null;
  /**
   * Worker-owned dry run of the complete apply plan Save would build. It runs
   * only once every other check admits apply; null means the plan succeeds.
   */
  preflightTavernApplyPlan?: () => TavernAdmittedVerdict['tavernApplyRejection'];
  missingActualReason: 'pending-card-context' | 'network-incomplete';
  /**
   * The Worker's in-place replacement analyses of the installed and the
   * proposed configuration, the captured content of each proposed target and
   * the planned restores. Null or absent until the Worker derives them.
   */
  replacements?: LocalPreviewReplacementPreview | null;
}>;

function hasBlockingActualDiagnostic(actual: LocalPreviewActualStateV1): boolean {
  return [
    ...actual.diagnostics,
    ...(actual.core?.diagnostics ?? []),
    ...actual.packages.flatMap(({ diagnostics }) => diagnostics),
  ].some(({ effect }) => effect === 'blocking');
}

function createTavernApplyCapability(
  input: LocalPreviewProjectionInputV1,
  verdict: LocalPreviewVerdictResultV1,
): LocalPreviewTavernApplyCapabilityV1 {
  if (input.readOnly || input.tavernInstallationPackageIds === null) return null;
  if (isLocalPreviewVerdictApplicableV1(verdict)) {
    return input.closure === null ? null : Object.freeze({ mode: 'source-target' });
  }

  const actual = input.actual;
  if (
    actual?.cardContext !== 'unsupported-card'
    || hasBlockingActualDiagnostic(actual)
    || input.packageIntents.size === 0
    || [...input.packageContent.values()].some(
      hasLocalPreviewPackageWorkspaceChangesV1,
    )
    || [...input.packageIntents.values()].some(
      ({ operation }) => operation !== 'remove',
    )
  ) return null;

  const removePackageIds = [...input.packageIntents.keys()].sort(
    compareUtf16CodeUnits,
  );
  const actualPackageIds = new Set(actual.packages.map(({ id }) => id));
  const installedPackageIds = new Set(input.tavernInstallationPackageIds);
  if (removePackageIds.some((packageId) => (
    !actualPackageIds.has(packageId) || !installedPackageIds.has(packageId)
  ))) return null;

  const baseline = createLocalPreviewProposalStateV1(actual);
  const direct = input.proposalState ?? baseline;
  if (
    direct.actual !== actual
    || !localPreviewProposalVisibleStateEqualV1(direct, baseline)
  ) return null;

  return Object.freeze({
    mode: 'package-removal',
    removePackageIds,
  });
}

function createPackageSelections(
  state: LocalPreviewProposalStateV1,
  packageIntents: LocalPreviewProjectionInputV1['packageIntents'],
): readonly LocalPreviewPackageSelectionViewModelV1[] {
  const actualPackages = new Map(
    state.actual?.packages.map((pkg) => [pkg.id, pkg] as const) ?? [],
  );
  const proposedPackages = new Map(
    state.packages.map((pkg) => [pkg.id, pkg] as const),
  );
  const hardPins = new Set(state.hardPins.map(({ packageId }) => packageId));
  const packageIds = [...new Set([
    ...actualPackages.keys(),
    ...proposedPackages.keys(),
    ...packageIntents.keys(),
  ])].sort(compareUtf16CodeUnits);
  assertLocalPreviewViewModelProfileV1('packageSelections', packageIds.length);

  return packageIds.map((packageId) => {
    const actual = actualPackages.get(packageId);
    const proposed = proposedPackages.get(packageId);
    const intent = packageIntents.get(packageId);
    return {
      packageId,
      actualVersion: actual?.selectedRelease?.version ?? null,
      proposedVersion: proposed?.version ?? null,
      actual: actual !== undefined,
      proposed: proposed !== undefined,
      hardPinned: hardPins.has(packageId),
      intent: intent ? { ...intent } : null,
    };
  });
}

/** Intents and package content carry decoded package IDs, which name their type. */
function decodedPackageType(packageId: string): WorkshopPackageType {
  const packageType = workshopPackageTypeOf(packageId);
  if (packageType === undefined) throw new TypeError('Expected a decoded package ID');
  return packageType;
}

function releaseKey(packageId: string, version: string): string {
  return `${packageId}\u0000${version}`;
}

function proposedPackageForPin(
  current: LocalPreviewProposedPackageV1 | null,
  packageId: string,
  version: string,
  registryIndex: VerifiedPinnedRegistryIndexV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
  actualPackageIds: ReadonlySet<string>,
  execution: LocalExecutionGatesV1,
): LocalPreviewProposedPackageV1 {
  const registryPackage = registryIndex.current.packages.find(
    (candidate) => candidate.packageId === packageId,
  );
  if (
    !registryPackage
    || registryPackage.availability !== 'available'
  ) {
    throw new TypeError('Direct package intent does not exist in the pinned Registry Index');
  }
  const release = registryPackage.releases.find(
    (candidate) => candidate.version === version,
  );
  if (!release) {
    throw new TypeError('Direct package intent does not exist in the pinned Registry Index');
  }

  const hydrated = closure?.releases.find((candidate) => (
    candidate.packageId === packageId && candidate.version === version
  ));
  const artifactSha256 = release.artifact.sha256;
  const provenance = actualPackageIds.has(packageId) ? 'actual' as const : 'user' as const;
  if (hydrated) {
    const migrated = rebaseLocalPreviewExactReleaseV1(
      current,
      {
        packageId,
        packageType: registryPackage.type,
        version,
        artifactSha256,
        // A replacement owns no physical entry or switch; only additions install.
        entries: localPreviewInstallableAddedEntriesV1(hydrated.document.entries).map(([entryId, entry]) => ({
          entryId,
          kind: entry.type,
          defaultEnabled: entry.defaultEnabled,
        })),
      },
      execution,
    );
    return Object.freeze({
      ...migrated,
      availability: release.availability,
      installationOwnership: 'manual',
      provenance,
    });
  }

  return Object.freeze({
    kind: 'package',
    id: packageId,
    packageType: registryPackage.type,
    version,
    artifactSha256,
    availability: release.availability,
    installationOwnership: 'manual',
    // Until the exact ReleaseDocument is verified, retain only already known
    // switches. This prevents a version choice from inventing entry defaults.
    entries: current?.entries ?? Object.freeze([]),
    provenance,
  });
}

function createDirectProposalState(
  input: LocalPreviewProjectionInputV1,
): LocalPreviewProposalStateV1 {
  const base = input.proposalState ?? createLocalPreviewProposalStateV1(input.actual);
  if (base.actual !== input.actual) {
    throw new TypeError('Proposal must belong to the current actual state');
  }
  const actualPackageIds = new Set(input.actual?.packages.map(({ id }) => id) ?? []);
  const packagesById = new Map(base.packages.map((pkg) => [pkg.id, pkg] as const));
  const hardPins = new Map(base.hardPins.map(({ packageId, version }) => (
    [packageId, version] as const
  )));
  const hardExclusions = new Set(base.hardExclusions);

  for (const [packageId, intent] of [...input.packageIntents]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))) {
    if (intent.operation === 'remove') {
      packagesById.delete(packageId);
      hardPins.delete(packageId);
      hardExclusions.add(packageId);
      continue;
    }
    if (intent.operation === 'pin') {
      if (intent.version === null || input.registryIndex === null) {
        throw new TypeError('An exact package intent requires the pinned Registry Index');
      }
      packagesById.set(packageId, proposedPackageForPin(
        packagesById.get(packageId) ?? null,
        packageId,
        intent.version,
        input.registryIndex,
        input.closure,
        actualPackageIds,
        input.actual ?? { regexExecution: null, scriptExecution: null },
      ));
      hardPins.set(packageId, intent.version);
      hardExclusions.delete(packageId);
      continue;
    }
    if (!packagesById.has(packageId)) {
      packagesById.set(packageId, Object.freeze({
        kind: 'package',
        id: packageId,
        packageType: decodedPackageType(packageId),
        version: null,
        artifactSha256: null,
        availability: 'unresolved',
        installationOwnership: 'manual',
        entries: Object.freeze([]),
        provenance: 'user',
      }));
    }
  }

  return deepFreezeLocalPreviewValue({
    actual: input.actual,
    core: base.core,
    packages: [...packagesById.values()],
    hardPins: [...hardPins].sort(([left], [right]) => (
      compareUtf16CodeUnits(left, right)
    )).map(([packageId, version]) => ({ packageId, version })),
    hardExclusions: [...hardExclusions].sort(compareUtf16CodeUnits),
    resolution: base.resolution,
    sessionRevision: Math.max(input.sessionRevision, base.sessionRevision),
    usedActionIds: base.usedActionIds,
    undoStack: base.undoStack,
  }) as LocalPreviewProposalStateV1;
}

/**
 * Projects the same direct intents and physical sources for graph, diff and
 * detail views. Source-only packages do not become installation targets.
 */
export function createLocalPreviewEffectiveProposalStateV1(
  input: LocalPreviewProjectionInputV1,
): LocalPreviewProposalStateV1 {
  return projectPhysicalSourcePackages(createDirectProposalState(input), input).state;
}

/** Show unrecorded source content without adding it to the intended install. */
function projectPhysicalSourcePackages(
  state: LocalPreviewProposalStateV1,
  input: LocalPreviewProjectionInputV1,
): Readonly<{
  state: LocalPreviewProposalStateV1;
  sourceOnlyPackageIds: readonly string[];
}> {
  if (state.actual === null || input.tavernInstallationPackageIds === null) {
    return { state, sourceOnlyPackageIds: [] };
  }
  const actual = state.actual;
  const recordedIds = new Set(actual.packages.map(({ id }) => id));
  const observed = new Map<string, LocalPreviewActualPackageV1>();
  for (const content of input.packageContent.values()) {
    if (recordedIds.has(content.packageId)) continue;
    const entries = content.entries.flatMap((entry) => entry.actualEnabled === null ? [] : [{
      entryId: entry.entryId,
      kind: entry.kind,
      enabled: entry.actualEnabled,
      effectiveEnabled: resolveLocalEntryEffectiveEnabledV1(entry.kind, entry.actualEnabled, actual),
      defaultEnabled: entry.defaultEnabled,
      bindingStatus: 'recognized' as const,
      diagnostics: [],
    }]);
    if (entries.length === 0) continue;
    const release = {
      version: content.version,
      artifactSha256: null,
      availability: content.availability,
    };
    const previous = observed.get(content.packageId);
    observed.set(content.packageId, {
      kind: 'package',
      id: content.packageId,
      packageType: decodedPackageType(content.packageId),
      installationOwnership: 'manual',
      selectedRelease: previous === undefined ? release : null,
      observedReleases: [...(previous?.observedReleases ?? []), release],
      entries: [...(previous?.entries ?? []), ...entries],
      diagnostics: [],
    });
  }
  return {
    state: observed.size === 0 ? state : {
      ...state,
      actual: { ...actual, packages: [...actual.packages, ...observed.values()] },
    },
    sourceOnlyPackageIds: [...observed.keys()],
  };
}

/** Entry changes are meaningful only after the exact release was authenticated. */
function removeUnverifiedEntryChanges(
  diff: LocalPreviewDiffV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): LocalPreviewDiffV1 {
  const hydrated = new Set((closure?.releases ?? []).map(({ packageId, version }) => (
    releaseKey(packageId, version)
  )));
  const nodes = diff.nodes.map((node) => {
    if (
      node.kind !== 'package'
      || node.change === 'unchanged'
      || (
        node.afterVersion !== null
        && hydrated.has(releaseKey(node.id, node.afterVersion))
      )
    ) {
      return node;
    }
    return Object.freeze({ ...node, entries: Object.freeze([]) });
  });
  return deepFreezeLocalPreviewValue({
    nodes,
    summary: {
      ...diff.summary,
      changedEntries: nodes.reduce((count, node) => count + node.entries.filter(
        ({ change }) => change !== 'unchanged',
      ).length, 0),
    },
  }) as LocalPreviewDiffV1;
}

function contentAndScopeDiagnostics(
  state: LocalPreviewProposalStateV1,
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>,
): readonly Readonly<{
  code: 'MODIFIED_LOCAL_CONTENT' | 'EXTERNAL_SCOPE_UNVERIFIED';
}>[] {
  const diagnostics: Array<Readonly<{
    code: 'MODIFIED_LOCAL_CONTENT' | 'EXTERNAL_SCOPE_UNVERIFIED';
  }>> = [];
  if ([...packageContent.values()].some(({ entries }) => entries.some((entry) => (
    entry.proposedContentStatus === 'modified-package-content'
  )))) {
    diagnostics.push(Object.freeze({ code: 'MODIFIED_LOCAL_CONTENT' }));
  }
  if (
    state.actual
    && !isLocalSnapshotCoverageComplete(state.actual.coverage)
  ) {
    diagnostics.push(Object.freeze({ code: 'EXTERNAL_SCOPE_UNVERIFIED' }));
  }
  return Object.freeze(diagnostics);
}

function targetEvidenceComplete(
  state: LocalPreviewProposalStateV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): boolean {
  if (state.resolution.status === 'unsatisfiable') return true;
  if (state.resolution.status === 'incomplete') return false;
  if (state.resolution.status === 'unchecked') {
    if (state.actual?.closureStatus !== 'complete') return false;
    const actual = new Map(state.actual.packages.map((pkg) => (
      [pkg.id, pkg.selectedRelease] as const
    )));
    return actual.size === state.packages.length
      && state.packages.every((pkg) => {
        const release = actual.get(pkg.id);
        return release !== undefined
          && release !== null
          && pkg.version === release.version
          && pkg.artifactSha256 === release.artifactSha256;
      });
  }
  const hydrated = new Set((closure?.releases ?? []).map(({ packageId, version }) => (
    releaseKey(packageId, version)
  )));
  return state.packages.every((pkg) => (
    pkg.version !== null
    && pkg.availability === 'available'
    && hydrated.has(releaseKey(pkg.id, pkg.version))
  ));
}

type TavernAdmittedVerdict = Readonly<{
  verdict: LocalPreviewVerdictResultV1;
  tavernApplyRejection: Readonly<{
    code: 'TAVERN_APPLY_SOURCE_UNVERIFIED' | 'TAVERN_APPLY_PLAN_INVALID';
    rejection: LocalPreviewTavernApplyRejectionV1;
  }> | null;
}>;

function admitted(verdict: LocalPreviewVerdictResultV1): TavernAdmittedVerdict {
  return Object.freeze({ verdict, tavernApplyRejection: null });
}

function proposalVerdict(
  state: LocalPreviewProposalStateV1,
  input: Pick<
    LocalPreviewProjectionInputV1,
    | 'checking'
    | 'readOnly'
    | 'missingActualReason'
    | 'registryIndex'
    | 'closure'
    | 'packageContent'
    | 'tavernInstallationPackageIds'
    | 'preflightTavernApplyPlan'
    | 'replacements'
  >,
): TavernAdmittedVerdict {
  const historicalDiagnostics = input.registryIndex
    ? analyzeLocalPreviewHistoricalRelationsV1({
        state,
        registryIndex: input.registryIndex,
      }).proposed.diagnosticCodes.map((code) => ({ code }))
    : [];
  if (input.checking) {
    return admitted(evaluateLocalPreviewVerdictV1({
      state,
      phase: 'checking',
      closureComplete: false,
      diagnostics: historicalDiagnostics,
    }));
  }
  if (input.readOnly) {
    return admitted(evaluateLocalPreviewVerdictV1({
      state,
      phase: 'snapshot-expired',
      closureComplete: false,
      diagnostics: historicalDiagnostics,
    }));
  }
  if (
    state.actual === null
    && input.missingActualReason === 'network-incomplete'
  ) {
    return admitted(evaluateLocalPreviewVerdictV1({
      state,
      phase: 'network-incomplete',
      closureComplete: false,
      diagnostics: historicalDiagnostics,
    }));
  }
  if (
    state.actual === null
    || state.actual.cardContext === 'unsupported-card'
  ) {
    return admitted(evaluateLocalPreviewVerdictV1({
      state,
      phase: 'complete',
      closureComplete: false,
      diagnostics: historicalDiagnostics,
    }));
  }
  const closureComplete = targetEvidenceComplete(state, input.closure);
  const diagnostics = [
    ...historicalDiagnostics,
    ...contentAndScopeDiagnostics(state, input.packageContent),
    // Each in-place replacement that cannot be written blocks before any host mutation.
    ...localPreviewReplacementCheckDiagnosticsV1(input.replacements?.proposed ?? null),
  ];
  const verdict = evaluateLocalPreviewVerdictV1({
    state,
    phase: 'complete',
    closureComplete,
    diagnostics,
  });
  // Hydrated Tavern evidence that the plan owner rejects withholds apply, so
  // the verdict must say so instead of reporting checks passed.
  if (
    !isLocalPreviewVerdictApplicableV1(verdict)
    || input.tavernInstallationPackageIds === null
    || input.closure === null
  ) return admitted(verdict);
  const tavernApplyRejection = input.preflightTavernApplyPlan?.() ?? null;
  if (tavernApplyRejection === null) return admitted(verdict);
  return Object.freeze({
    verdict: evaluateLocalPreviewVerdictV1({
      state,
      phase: 'complete',
      closureComplete,
      diagnostics: [
        ...diagnostics,
        { code: tavernApplyRejection.code },
      ],
    }),
    tavernApplyRejection: Object.freeze(tavernApplyRejection),
  });
}

function reasonNodeId(nodeId: string): string {
  return localPreviewViewModelNodeId(localPreviewViewModelRelationTargetKind(nodeId), nodeId);
}

function reasonNodeIds(reason: LocalPreviewResolutionReasonV1): readonly string[] {
  if (reason.kind === 'dependency-cycle') return reason.nodeIds.map(reasonNodeId);
  if (reason.kind === 'dependency' || reason.kind === 'conflict') {
    return [reasonNodeId(reason.sourceNodeId), reasonNodeId(reason.targetNodeId)];
  }
  return [reasonNodeId(reason.nodeId)];
}

function evidenceForReasons(
  reasons: readonly LocalPreviewResolutionReasonV1[],
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[],
  graph: LocalPreviewGraphViewModelV1,
  explanations: readonly LocalPreviewResolutionExplanationV1[],
): LocalPreviewDiagnosticEvidenceV1 {
  const nodeIds = new Set(reasons.flatMap(reasonNodeIds));
  const edgeIds = new Set<string>();
  const unresolvedRelationIds = new Set<string>();
  for (const reason of reasons) {
    if (reason.kind !== 'dependency' && reason.kind !== 'conflict') continue;
    const source = reasonNodeId(reason.sourceNodeId);
    const target = reasonNodeId(reason.targetNodeId);
    for (const edge of graph.edges) {
      const matches = reason.kind === 'dependency'
        ? edge.kind === 'dependency'
          && edge.sourceNodeId === source
          && edge.targetNodeId === target
        : edge.kind === 'conflict'
          && new Set([edge.sourceNodeId, edge.targetNodeId]).has(source)
          && new Set([edge.sourceNodeId, edge.targetNodeId]).has(target);
      if (matches) edgeIds.add(edge.edgeId);
    }
    for (const relation of graph.unresolvedRelations) {
      if (
        relation.kind === reason.kind
        && relation.declaredByNodeId === source
        && relation.targetNodeId === target
      ) {
        unresolvedRelationIds.add(relation.relationId);
      }
    }
  }
  return Object.freeze({
    diagnosticCodes,
    nodeIds: uniqueSortedViewModelText(nodeIds),
    edgeIds: uniqueSortedViewModelText(edgeIds),
    unresolvedRelationIds: uniqueSortedViewModelText(unresolvedRelationIds),
    explanations,
  });
}

function resolutionEvidenceForState(
  state: LocalPreviewProposalStateV1,
  graph: LocalPreviewGraphViewModelV1,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): LocalPreviewDiagnosticEvidenceV1 | null {
  if (state.resolution.status !== 'unsatisfiable') {
    return null;
  }
  return evidenceForReasons(
    state.resolution.reasons,
    state.resolution.diagnosticCodes as readonly LocalPreviewVerdictDiagnosticCode[],
    graph,
    createLocalPreviewResolutionExplanationsV1({
      reasons: state.resolution.reasons,
      hardPins: state.hardPins,
      hardExclusions: state.hardExclusions,
      registryIndex,
    }),
  );
}

function minimumConflictForState(
  state: LocalPreviewProposalStateV1,
  graph: LocalPreviewGraphViewModelV1,
): LocalPreviewDiagnosticEvidenceV1 | null {
  if (state.resolution.status !== 'unsatisfiable') {
    return null;
  }
  const conflictReasons = state.resolution.reasons.filter((reason) => (
    reason.kind === 'conflict'
  ));
  if (conflictReasons.length === 0) return null;
  return evidenceForReasons(
    conflictReasons,
    state.resolution.diagnosticCodes.filter((code) => (
      code === 'DEPENDENCY_CONFLICT'
    )) as readonly LocalPreviewVerdictDiagnosticCode[],
    graph,
    Object.freeze([]),
  );
}

/**
 * The ineligible historical releases the proposal names, from the relations
 * of its selected releases and from a failed solve, each with the card
 * components it conflicts with.
 */
function ineligibleReleaseDetails(
  state: LocalPreviewProposalStateV1,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): ReturnType<typeof presentLocalPreviewIneligibleReleases> {
  const fromRelations = registryIndex === null ? [] : analyzeLocalPreviewHistoricalRelationsV1({
    state,
    registryIndex,
  }).proposed.relations
    .filter(({ satisfaction }) => satisfaction === 'ineligible')
    .map(({ declaredBy, target }) => ({
      packageId: declaredBy.id,
      version: declaredBy.version,
      componentIds: [target.id],
    }));
  const fromResolution = state.resolution.status === 'unsatisfiable'
    ? state.resolution.reasons.flatMap((reason) => reason.kind === 'release-ineligible'
      ? [{ packageId: reason.nodeId, version: reason.version, componentIds: reason.componentIds }]
      : [])
    : [];
  return presentLocalPreviewIneligibleReleases([...fromRelations, ...fromResolution]);
}

function assembleProjection(
  kind: LocalPreviewProjectionV1['kind'],
  state: LocalPreviewProposalStateV1,
  diff: LocalPreviewDiffV1,
  verdict: LocalPreviewVerdictResultV1,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
  packageIntents: LocalPreviewProjectionInputV1['packageIntents'],
  readOnly: boolean,
  tavernApply: LocalPreviewTavernApplyCapabilityV1,
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>,
  closureUsage: LocalPreviewClosureUsageV1 | null,
  tavernApplyRejection: TavernAdmittedVerdict['tavernApplyRejection'],
  sourceOnlyPackageIds: readonly string[],
  replacements: LocalPreviewReplacementPreview | null,
): LocalPreviewProjectionV1 {
  const graph = createLocalPreviewGraphViewModelV1({
    state,
    diff,
    verdict,
    readOnly,
    registryIndex,
    packageContent,
    sourceOnlyPackageIds,
    replacements,
  });
  const ineligible = ineligibleReleaseDetails(state, registryIndex);
  const checkDetails: Partial<Record<LocalPreviewVerdictDiagnosticCode, readonly LocalPreviewDiagnosticDetailV1[]>> = {
    ...presentLocalPreviewReplacementDetails(replacements?.proposed ?? null),
    ...(ineligible.details.length === 0 ? {} : { RELEASE_INELIGIBLE: ineligible.details }),
    ...(tavernApplyRejection === null ? {} : {
      [tavernApplyRejection.code]: [
        presentLocalPreviewTavernApplyRejection(tavernApplyRejection.rejection),
        ...presentLocalPreviewTavernApplyEvidence(tavernApplyRejection.rejection.evidence),
      ],
    }),
  };
  const diagnosticEvidence = resolutionEvidenceForState(
    state,
    graph,
    registryIndex,
  );
  const minimumConflict = minimumConflictForState(state, graph);
  const projection = localPreviewProjectionSchemaV1.parse({
    kind,
    closure: closureUsage === null ? null : { ...closureUsage },
    packages: createPackageSelections(state, packageIntents),
    capabilities: {
      repair: isLocalPreviewRepairAvailableV1({ state, verdict, readOnly }),
      tavernApply,
    },
    graph,
    diff: createLocalPreviewUnifiedDiffViewModelV1({
      diff,
      graph,
      registryIndex,
      packageContent,
    }),
    overlay: createLocalPreviewDiagnosticOverlayViewModelV1({
      graph,
      verdict,
      actualDiagnostics: state.actual?.diagnostics,
      diagnosticEvidence,
      minimumConflict,
      checkDetails,
    }),
  });
  return freezeLocalPreviewViewModel(projection) as LocalPreviewProjectionV1;
}

export function createLocalPreviewProjectionV1(
  input: LocalPreviewProjectionInputV1,
): LocalPreviewProjectionV1 {
  const proposal = createDirectProposalState(input);
  const { state, sourceOnlyPackageIds } = projectPhysicalSourcePackages(proposal, input);
  const replacements = input.replacements ?? null;
  const diff = removeUnverifiedEntryChanges(
    createLocalPreviewDiffV1(
      state,
      replacements === null ? null : { actual: replacements.actual, proposed: replacements.proposed },
    ),
    input.closure,
  );
  const hasDirectChanges = Object.values(diff.summary).some((count) => count > 0);
  const { verdict, tavernApplyRejection } = proposalVerdict(proposal, input);
  const kind: LocalPreviewProjectionV1['kind'] = verdict.status === 'verdict'
    ? 'resolved'
    : input.packageIntents.size > 0 || hasDirectChanges
      ? 'intent-overlay'
    : input.actual === null
      ? 'empty'
      : 'actual-only';
  return assembleProjection(
    kind,
    state,
    diff,
    verdict,
    input.registryIndex,
    input.packageIntents,
    input.readOnly,
    createTavernApplyCapability(input, verdict),
    input.packageContent,
    input.closure === null
      ? null
      : Object.freeze({
          releases: input.closure.usage.releases,
          entries: input.closure.usage.entries,
          releaseDocumentBytes: input.closure.usage.releaseDocumentBytes,
        }),
    tavernApplyRejection,
    sourceOnlyPackageIds,
    replacements,
  );
}
