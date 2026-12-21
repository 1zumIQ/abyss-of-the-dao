import { workshopPackageTypeOf, type WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  analyzeLocalPreviewHistoricalRelationsV1,
  createLocalPreviewDiffV1,
  type LocalPreviewDiffV1,
} from '@daoyuan/previewer/domain';
import {
  applyLocalPreviewPackageActionsV1,
  createLocalPreviewProposalStateV1,
  localPreviewProposalVisibleStateEqualV1,
  selectedBuiltinDlcs,
  type LocalPreviewProposalStateV1,
  type LocalPreviewPackageBatchMemberV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  deepFreezeLocalPreviewValue,
  installedCardBundles,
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
  localPreviewPackageContentKeyV1 as releaseKey,
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import {
  isLocalSnapshotCoverageComplete,
  resolveLocalEntryEffectiveEnabledV1,
} from '@daoyuan/previewer/domain/local-snapshot';
import {
  hydratedReleaseLookup,
  type HydratedReleaseDocumentClosureV1,
} from '@daoyuan/previewer/domain/release-document-closure';
import { type LocalPreviewResolutionReasonV1 } from '@daoyuan/previewer/domain/resolution-reason';
import type { LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';

import { pinnedRegistryLookupV1, releaseSelection, type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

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
  directedRelationId,
  edgeCoordinates,
  graphStateIndex,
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

type LocalPreviewProjectionInputV1 = Readonly<{
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
  actual: LocalPreviewActualStateV1 | null;
  /** Worker-owned direct edits; omitted before actual-state verification. */
  proposalState?: LocalPreviewProposalStateV1 | null;
  closure: HydratedReleaseDocumentClosureV1 | null;
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
  packageIntents: ReadonlyMap<string, NonNullable<LocalPreviewPackageSelectionViewModelV1['intent']>>;
  sessionRevision: number;
  checking: boolean;
  readOnly: boolean;
  /** Null for ordinary files; an empty array is a real uninstalled Tavern capture. */
  tavernInstallationPackageIds: readonly string[] | null;
  /**
   * Worker-owned dry run of the complete apply plan Save would build. It runs
   * only once every other check admits apply; null means the plan succeeds.
   */
  preflightTavernApplyPlan?: (
    capability: NonNullable<LocalPreviewTavernApplyCapabilityV1>,
  ) => TavernAdmittedVerdict['tavernApplyRejection'];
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
  const { actualPackages, proposedPackages } = graphStateIndex(state);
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
      intent: intent ?? null,
    };
  });
}

/** Intents and package content carry decoded package IDs, which name their type. */
function decodedPackageType(packageId: string): WorkshopPackageType {
  const packageType = workshopPackageTypeOf(packageId);
  if (packageType === undefined) throw new TypeError('Expected a decoded package ID');
  return packageType;
}

/** Solved actions already live in Proposal. Only provisional and removal-only views need an overlay. */
function createDirectProposalState(input: LocalPreviewProjectionInputV1): LocalPreviewProposalStateV1 {
  const base = input.proposalState ?? createLocalPreviewProposalStateV1(input.actual);
  if (base.actual !== input.actual) throw new TypeError('Proposal must belong to the current actual state');
  if (input.packageIntents.size === 0 || (
    input.proposalState && base.resolution.status !== 'unchecked'
    && input.actual?.cardContext !== 'unsupported-card'
  )) return base;

  const pending: LocalPreviewPackageBatchMemberV1[] = [];
  const selected = new Set(base.packages.map(({ id }) => id));
  for (const [packageId, intent] of input.packageIntents) {
    if (intent.operation === 'remove') {
      if (selected.has(packageId)) pending.push({ kind: 'remove-package', packageId });
    } else if (!input.proposalState && intent.operation === 'pin') {
      const lookup = input.registryIndex && pinnedRegistryLookupV1(input.registryIndex.current);
      const pkg = lookup?.registryPackage(packageId);
      const release = lookup && pkg?.availability === 'available' && lookup.release(pkg, intent.version);
      if (!release) throw new TypeError('Direct package intent does not exist in the pinned Registry Index');
      pending.push({
        kind: 'pin-package',
        selection: releaseSelection(pkg, release),
      });
    } else if (!input.proposalState && !selected.has(packageId)) {
      pending.push({ kind: 'add-package', packageId, packageType: decodedPackageType(packageId) });
    }
  }
  if (!pending.length) return base;
  return deepFreezeLocalPreviewValue({
    ...base,
    ...applyLocalPreviewPackageActionsV1(base, pending),
    sessionRevision: input.sessionRevision,
  });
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
  const recordedIds = graphStateIndex(state).actualPackages;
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
    state: observed.size === 0 ? state : deepFreezeLocalPreviewValue({
      ...state,
      actual: { ...actual, packages: [...actual.packages, ...observed.values()] },
    }),
    sourceOnlyPackageIds: [...observed.keys()],
  };
}

/** Entry changes are meaningful only after the exact release was authenticated. */
function removeUnverifiedEntryChanges(
  diff: LocalPreviewDiffV1,
  closure: HydratedReleaseDocumentClosureV1 | null,
): LocalPreviewDiffV1 {
  const hydrated = hydratedReleaseLookup(closure);
  let nodes: LocalPreviewDiffV1['nodes'][number][] | undefined;
  let { changedEntries } = diff.summary;
  for (const [index, node] of diff.nodes.entries()) {
    if (node.kind !== 'package' || node.change === 'unchanged' || !node.entries.length
      || (node.afterVersion !== null && hydrated.has(releaseKey(node.id, node.afterVersion)))) continue;
    nodes ??= diff.nodes.slice();
    for (const entry of node.entries) if (entry.change !== 'unchanged') changedEntries--;
    nodes[index] = { ...node, entries: [] };
  }
  return nodes ? deepFreezeLocalPreviewValue({ nodes, summary: { ...diff.summary, changedEntries } }) : diff;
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
  const hydrated = hydratedReleaseLookup(closure);
  return state.packages.every((pkg) => (
    pkg.version !== null
    && pkg.availability === 'available'
    && hydrated.has(releaseKey(pkg.id, pkg.version))
  ));
}

type TavernAdmittedVerdict = Readonly<{
  tavernApply: LocalPreviewTavernApplyCapabilityV1;
  verdict: LocalPreviewVerdictResultV1;
  tavernApplyRejection: Readonly<{
    code: 'TAVERN_APPLY_SOURCE_UNVERIFIED' | 'TAVERN_APPLY_PLAN_INVALID';
    rejection: LocalPreviewTavernApplyRejectionV1;
  }> | null;
}>;

function proposalVerdict(
  state: LocalPreviewProposalStateV1,
  graph: LocalPreviewProposalStateV1,
  input: LocalPreviewProjectionInputV1,
): TavernAdmittedVerdict {
  const phase = input.checking ? 'checking'
    : input.readOnly ? 'snapshot-expired'
    : state.actual === null && input.missingActualReason === 'network-incomplete'
      ? 'network-incomplete' : 'complete';
  const checkTarget = phase === 'complete' && state.actual !== null
    && state.actual.cardContext !== 'unsupported-card';
  const diagnostics = [
    ...(input.registryIndex
      ? analyzeLocalPreviewHistoricalRelationsV1({ state: graph, registryIndex: input.registryIndex })
        .proposed.diagnosticCodes.map((code) => ({ code }))
      : []),
    ...(checkTarget ? contentAndScopeDiagnostics(state, input.packageContent) : []),
    // Each in-place replacement that cannot be written blocks before any host mutation.
    ...(checkTarget ? localPreviewReplacementCheckDiagnosticsV1(input.replacements?.proposed ?? null) : []),
  ];
  const closureComplete = checkTarget && targetEvidenceComplete(state, input.closure);
  const verdict = evaluateLocalPreviewVerdictV1({ state, phase, closureComplete, diagnostics });
  const tavernApply = phase === 'complete' ? createTavernApplyCapability(input, verdict) : null;
  const tavernApplyRejection = tavernApply && input.preflightTavernApplyPlan?.(tavernApply);
  if (!tavernApplyRejection) return { verdict, tavernApply, tavernApplyRejection: null };
  // Unsupported cards keep their no-verdict status, with the removal failure in the overlay.
  return {
    verdict: evaluateLocalPreviewVerdictV1({
      state,
      phase,
      closureComplete,
      diagnostics: [...diagnostics, { code: tavernApplyRejection.code }],
    }),
    tavernApply: null,
    tavernApplyRejection,
  };
}

function reasonNodeId(nodeId: string): string {
  return localPreviewViewModelNodeId(localPreviewViewModelRelationTargetKind(nodeId), nodeId);
}

function evidenceForReasons(
  reasons: readonly LocalPreviewResolutionReasonV1[],
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[],
  explanations: readonly LocalPreviewResolutionExplanationV1[],
): LocalPreviewDiagnosticEvidenceV1 {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const unresolvedRelationIds = new Set<string>();
  for (const reason of reasons) {
    if (reason.kind === 'dependency-cycle') {
      for (const id of reason.nodeIds) nodeIds.add(reasonNodeId(id));
      continue;
    }
    if (reason.kind !== 'dependency' && reason.kind !== 'conflict') {
      nodeIds.add(reasonNodeId(reason.nodeId));
      continue;
    }
    const source = reasonNodeId(reason.sourceNodeId);
    const target = reasonNodeId(reason.targetNodeId);
    nodeIds.add(source);
    nodeIds.add(target);
    // The overlay filters both kinds of reference against the visible graph.
    edgeIds.add(edgeCoordinates({ kind: reason.kind, declaredByNodeId: source, targetNodeId: target }).key);
    unresolvedRelationIds.add(directedRelationId(reason.kind, source, target));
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
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): LocalPreviewDiagnosticEvidenceV1 | null {
  if (state.resolution.status !== 'unsatisfiable') {
    return null;
  }
  return evidenceForReasons(
    state.resolution.reasons,
    state.resolution.diagnosticCodes as readonly LocalPreviewVerdictDiagnosticCode[],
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
  const diagnosticEvidence = resolutionEvidenceForState(state, registryIndex);
  const minimumConflict = minimumConflictForState(state);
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

/** The graph and diff include card nodes. Artifact handling sees only external packages. */
function displayBundleMembership(state: LocalPreviewProposalStateV1) {
  const core = state.actual?.core;
  if (!state.actual || !core || !state.core?.installedBuiltinDlcs) return state;
  const installed = new Set(installedCardBundles(core));
  const selected = new Set(selectedBuiltinDlcs(state.core));
  const actual = [...installed].map((id): LocalPreviewActualPackageV1 => ({
    kind: 'package', id, packageType: 'dlc', installationOwnership: 'manual',
    selectedRelease: { version: core.version, artifactSha256: null, availability: 'available' },
    observedReleases: [], entries: [], diagnostics: [],
  }));
  const proposed = state.core.installedBuiltinDlcs.map((id): LocalPreviewProposalStateV1['packages'][number] => ({
    kind: 'package', id, packageType: 'dlc', installationOwnership: 'manual',
    provenance: installed.has(id) ? 'actual' : selected.has(id) ? 'user' : 'solver', availability: 'available',
    version: core.version, artifactSha256: null, entries: [],
  }));
  return deepFreezeLocalPreviewValue({
    ...state, packages: [...state.packages, ...proposed],
    actual: { ...state.actual, packages: [...state.actual.packages, ...actual] },
  });
}

/** The visible state also serves the Worker's selected-detail requests. */
export function createLocalPreviewEffectiveProposalStateV1(input: LocalPreviewProjectionInputV1) {
  const proposal = createDirectProposalState(input);
  const { state, sourceOnlyPackageIds } = projectPhysicalSourcePackages(proposal, input);
  return { proposal, state: displayBundleMembership(state), sourceOnlyPackageIds };
}

export function createLocalPreviewProjectionV1(
  input: LocalPreviewProjectionInputV1,
  { proposal, state, sourceOnlyPackageIds } = createLocalPreviewEffectiveProposalStateV1(input),
): LocalPreviewProjectionV1 {
  const replacements = input.replacements ?? null;
  const diff = removeUnverifiedEntryChanges(
    createLocalPreviewDiffV1(state, replacements),
    input.closure,
  );
  const hasDirectChanges = Object.values(diff.summary).some((count) => count > 0);
  const { verdict, tavernApply, tavernApplyRejection } = proposalVerdict(proposal, state, input);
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
    tavernApply,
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
