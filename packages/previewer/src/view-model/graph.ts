import type { WorkshopRelationKind } from '@daoyuan/domain/mod-content/primitives';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import { canChangeNodeMembership, type LocalPreviewGraphNodeViewModelV1, type LocalPreviewGraphViewModelV1 } from './contracts';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import type {
  LocalPreviewDiffV1,
  LocalPreviewHistoricalRelationAnalysisV1,
  LocalPreviewHistoricalRelationDiagnosticCodeV1,
  LocalPreviewHistoricalRelationSatisfactionV1,
  LocalPreviewHistoricalRelationV1,
  LocalPreviewNodeDiffV1,
  LocalPreviewRelationTargetKind,
} from '@daoyuan/previewer/domain';
import type {
  LocalPreviewActualDiagnosticV1,
  LocalPreviewRuntimeStatusV1,
} from '@daoyuan/previewer/domain/actual-state';
import type {
  LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import type {
  LocalPreviewProposalStateV1,
  LocalPreviewProposedPackageV1,
} from '@daoyuan/previewer/domain/proposal';
import {
  proposedPackageSupersedesActualDiagnostics,
  type LocalPreviewVerdictDiagnosticCode,
  type LocalPreviewVerdictResultV1,
} from '@daoyuan/previewer/domain/verdict';
import {
  pinnedRegistryLookupV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@daoyuan/previewer/domain/pinned-registry';
import { localPreviewReplacementTargetKey, type LocalPreviewReplacementPreview } from '@daoyuan/previewer/domain/replacements';
import { analyzeLocalPreviewHistoricalRelationsV1, localPreviewRelationTargetKind } from '@daoyuan/previewer/domain';
import { localPreviewPackageContentKeyV1 } from '@daoyuan/previewer/domain/package-release-content';

import { localPreviewDiagnosticCategoriesV1 } from './diagnostic-overlay';
import {
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeLabel,
  localPreviewViewModelNodeId,
  uniqueSortedViewModelText,
} from './shared';
import {
  createLocalPreviewReplacementTargetsViewModel,
  localPreviewReplacementNodeCodes,
} from './replacements';
import { assertLocalPreviewViewModelProfileV1 } from './profile';
import { availablePackageUpdateVersion } from './package-update';
import { releaseSupportsCoreVersion } from '@daoyuan/previewer/domain';

export type LocalPreviewGraphEdgeViewModelV1 = LocalPreviewGraphViewModelV1['edges'][number];
export type LocalPreviewGraphUnresolvedRelationV1 = LocalPreviewGraphViewModelV1['unresolvedRelations'][number];

type LocalPreviewGraphNodeChangeV1 = LocalPreviewGraphNodeViewModelV1['change'];
type LocalPreviewGraphAttentionV1 = LocalPreviewGraphNodeViewModelV1['attention'];
type LocalPreviewGraphRelationSatisfactionV1 = LocalPreviewGraphEdgeViewModelV1['satisfaction']['actual'];
type LocalPreviewGraphRelationDeclarationV1 = LocalPreviewGraphEdgeViewModelV1['declarations']['actual'][number];
type LocalPreviewGraphEdgeChangeV1 = LocalPreviewGraphEdgeViewModelV1['change'];

type LocalPreviewGraphNodeStatusLabelV1 = LocalPreviewGraphNodeViewModelV1['statusLabels'][number];
type LocalPreviewGraphEdgeStatusLabelV1 = LocalPreviewGraphEdgeViewModelV1['statusLabels'][number];

type LocalPreviewGraphViewModelInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  /** Captured, unrecorded packages whose pending cleanup remains inspectable. */
  sourceOnlyPackageIds?: readonly string[];
  diff: LocalPreviewDiffV1;
  verdict: LocalPreviewVerdictResultV1;
  readOnly: boolean;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
  /** The Worker's in-place replacement analyses of both sides; absent before they are derived. */
  replacements?: LocalPreviewReplacementPreview | null;
}>;

type RelationFact = Readonly<{
  kind: WorkshopRelationKind;
  declaredByNodeId: string;
  targetOwnerId: string;
  targetNodeId: string | null;
  targetKind: LocalPreviewRelationTargetKind;
  range: string;
  declaredAs?: readonly string[];
  satisfaction: LocalPreviewHistoricalRelationSatisfactionV1;
  verification: LocalPreviewGraphEdgeViewModelV1['verification'];
  diagnosticCode: Exclude<
    LocalPreviewHistoricalRelationDiagnosticCodeV1,
    'DEPENDENCY_CYCLE'
  > | null;
}>;

type EdgeAccumulator = {
  kind: RelationFact['kind'];
  sourceNodeId: string;
  targetNodeId: string;
  actual: RelationFact[];
  proposed: RelationFact[];
};

type UnresolvedAccumulator = {
  kind: RelationFact['kind'];
  declaredByNodeId: string;
  targetOwnerId: string;
  targetKind: LocalPreviewRelationTargetKind;
  targetNodeId: string;
  actual: RelationFact | null;
  proposed: RelationFact | null;
};

/** The entries of an installed package whose content the proposal restores. */
export function contentChangedEntries(
  node: LocalPreviewNodeDiffV1,
  packageContent: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1> | undefined,
): LocalPreviewPackageContentInventoryV1['entries'] {
  if (node.kind !== 'package' || node.beforeVersion === null) return [];
  return packageContent?.get(localPreviewPackageContentKeyV1(node.id, node.beforeVersion))
    ?.entries.filter(({ contentChangedFromActual }) => contentChangedFromActual) ?? [];
}

/** The one kind of change the map and the adjustments show for a node. */
export function nodeChange(
  diff: LocalPreviewNodeDiffV1,
  hasContentChanges: boolean,
): LocalPreviewGraphNodeChangeV1 {
  if (diff.change !== 'unchanged') return diff.change;
  return diff.runtimeStatusChanged
    || diff.installationOwnershipChanged
    || hasContentChanges
    || diff.entries.some(({ change }) => change !== 'unchanged')
    ? 'settings-changed'
    : 'preserved';
}

/** Keeps the analysis order: kind, declaring package, target, range. */
function visibleRelationFacts(
  relations: readonly LocalPreviewHistoricalRelationV1[],
  visibleNodeIds: ReadonlySet<string>,
): readonly RelationFact[] {
  return relations
    .map((relation): RelationFact => {
      // Both sides describe the proposed-visible graph. A previously missing
      // target may now exist; keep the old satisfaction on that same edge.
      const targetNodeId = localPreviewViewModelNodeId(relation.target.kind, relation.target.id);
      return {
        kind: relation.kind,
        declaredByNodeId: localPreviewViewModelNodeId(
          relation.declaredBy.kind,
          relation.declaredBy.id,
        ),
        targetOwnerId: relation.target.id,
        targetNodeId: visibleNodeIds.has(targetNodeId) ? targetNodeId : null,
        targetKind: relation.target.kind,
        range: relation.range,
        ...(relation.declaredAs && { declaredAs: relation.declaredAs }),
        satisfaction: relation.satisfaction,
        verification: relation.verification,
        diagnosticCode: relation.diagnosticCode,
      };
    })
    .filter(({ declaredByNodeId }) => visibleNodeIds.has(declaredByNodeId))
    // A conflict on a card component stays listed: it makes its release ineligible.
    .filter((fact) => (
      fact.kind === 'dependency'
      || fact.targetNodeId !== null
      || fact.diagnosticCode === 'RELEASE_INELIGIBLE'
    ));
}

function relationDeclaration(
  fact: RelationFact,
): LocalPreviewGraphRelationDeclarationV1 {
  if (fact.targetNodeId === null) {
    throw new TypeError('A graph edge declaration must target a visible node');
  }
  return {
    declaredByNodeId: fact.declaredByNodeId,
    targetNodeId: fact.targetNodeId,
    range: fact.range,
    ...(fact.declaredAs && { declaredAs: fact.declaredAs }),
  };
}

export function directedRelationId(kind: RelationFact['kind'], source: string, target: string): string {
  return `${kind}:${source}->${target}`;
}

export function edgeCoordinates(fact: Pick<RelationFact, 'kind' | 'declaredByNodeId' | 'targetNodeId'>): Readonly<{
  key: string;
  sourceNodeId: string;
  targetNodeId: string;
}> {
  if (fact.targetNodeId === null) {
    throw new TypeError('A graph edge must target a visible node');
  }
  if (fact.kind === 'dependency') {
    return {
      key: directedRelationId(fact.kind, fact.declaredByNodeId, fact.targetNodeId),
      sourceNodeId: fact.declaredByNodeId,
      targetNodeId: fact.targetNodeId,
    };
  }
  const [sourceNodeId, targetNodeId] = [fact.declaredByNodeId, fact.targetNodeId]
    .sort(compareUtf16CodeUnits) as [string, string];
  return {
    key: `conflict:${sourceNodeId}<->${targetNodeId}`,
    sourceNodeId,
    targetNodeId,
  };
}

function addEdgeFacts(
  edges: Map<string, EdgeAccumulator>,
  facts: readonly RelationFact[],
  side: 'actual' | 'proposed',
): void {
  for (const fact of facts) {
    if (fact.targetNodeId === null) continue;
    const coordinates = edgeCoordinates(fact);
    const edge = edges.get(coordinates.key) ?? {
      kind: fact.kind,
      sourceNodeId: coordinates.sourceNodeId,
      targetNodeId: coordinates.targetNodeId,
      actual: [],
      proposed: [],
    };
    edge[side].push(fact);
    edges.set(coordinates.key, edge);
  }
}

function declarationsForFacts(
  facts: readonly RelationFact[],
): readonly LocalPreviewGraphRelationDeclarationV1[] {
  return Object.freeze(facts.map(relationDeclaration));
}

function declarationsEqual(
  left: readonly LocalPreviewGraphRelationDeclarationV1[],
  right: readonly LocalPreviewGraphRelationDeclarationV1[],
): boolean {
  return left.length === right.length && left.every((declaration, index) => {
    const other = right[index];
    return declaration.declaredByNodeId === other?.declaredByNodeId
      && declaration.targetNodeId === other.targetNodeId
      && declaration.range === other.range
      && (declaration.declaredAs ?? []).join('\u0000') === (other.declaredAs ?? []).join('\u0000');
  });
}

function edgeChange(
  actual: readonly LocalPreviewGraphRelationDeclarationV1[],
  proposed: readonly LocalPreviewGraphRelationDeclarationV1[],
): LocalPreviewGraphEdgeChangeV1 {
  if (actual.length === 0) return 'added';
  if (proposed.length === 0) return 'removed';
  return declarationsEqual(actual, proposed) ? 'preserved' : 'changed';
}

function graphSatisfaction(
  facts: readonly RelationFact[],
): LocalPreviewGraphRelationSatisfactionV1 {
  if (facts.length === 0) return 'absent';
  if (facts.some(({ satisfaction }) => satisfaction === 'conflicting')) {
    return 'conflicting';
  }
  if (facts.some(({ satisfaction }) => (
    satisfaction === 'missing' || satisfaction === 'range-unsatisfied'
  ))) {
    return 'unsatisfied';
  }
  if (facts.some(({ satisfaction }) => satisfaction === 'unverified')) {
    return 'unverified';
  }
  if (facts.some(({ satisfaction }) => satisfaction === 'satisfied')) {
    return 'satisfied';
  }
  return 'unverified';
}

function factsVerification(
  facts: readonly RelationFact[],
): LocalPreviewGraphEdgeViewModelV1['verification'] {
  return facts.some(({ verification }) => verification === 'core-unverified')
    ? 'core-unverified'
    : 'verified';
}

function edgeAttention(
  satisfaction: LocalPreviewGraphRelationSatisfactionV1,
  verification: LocalPreviewGraphEdgeViewModelV1['verification'],
): LocalPreviewGraphAttentionV1 {
  if (verification === 'core-unverified') return 'warning';
  if (satisfaction === 'conflicting') return 'conflict';
  if (satisfaction === 'unsatisfied') return 'blocked';
  return satisfaction === 'unverified'
    ? 'warning'
    : 'none';
}

function edgeStatusLabels(
  kind: LocalPreviewGraphEdgeViewModelV1['kind'],
  change: LocalPreviewGraphEdgeChangeV1,
  attention: LocalPreviewGraphAttentionV1,
  verification: LocalPreviewGraphEdgeViewModelV1['verification'],
  dependencyCycle: boolean,
): readonly LocalPreviewGraphEdgeStatusLabelV1[] {
  const labels: LocalPreviewGraphEdgeStatusLabelV1[] = [];
  if (change === 'added') labels.push(`${kind}-added`);
  if (change === 'removed') labels.push(`${kind}-removed`);
  if (change === 'changed') labels.push('relation-changed');
  if (verification === 'core-unverified') labels.push('core-unverified');
  if (dependencyCycle) labels.push('dependency-cycle');
  if (attention === 'conflict') labels.push('conflicting');
  if (attention === 'blocked') labels.push('action-required');
  if (attention === 'warning' && labels.length === 0) labels.push('relation-unconfirmed');
  if (labels.length === 0) labels.push(kind);
  return Object.freeze(labels);
}

function relationFactKey(
  relation: Pick<RelationFact, 'declaredByNodeId' | 'targetOwnerId'>,
): string {
  return `${relation.declaredByNodeId}\u0000${relation.targetOwnerId}`;
}

function buildEdges(
  actualFacts: readonly RelationFact[],
  proposedFacts: readonly RelationFact[],
  proposedCycleRelationKeys: ReadonlySet<string>,
): readonly LocalPreviewGraphEdgeViewModelV1[] {
  const accumulators = new Map<string, EdgeAccumulator>();
  addEdgeFacts(accumulators, actualFacts, 'actual');
  addEdgeFacts(accumulators, proposedFacts, 'proposed');
  return [...accumulators.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([edgeId, edge]): LocalPreviewGraphEdgeViewModelV1 => {
      const actual = declarationsForFacts(edge.actual);
      const proposed = declarationsForFacts(edge.proposed);
      const actualSatisfaction = graphSatisfaction(edge.actual);
      const proposedSatisfaction = graphSatisfaction(edge.proposed);
      const verification = factsVerification([
        ...edge.actual,
        ...edge.proposed,
      ]);
      const dependencyCycle = edge.proposed.some((fact) => (
        proposedCycleRelationKeys.has(relationFactKey(fact))
      ));
      const attention = dependencyCycle && verification === 'verified'
        ? 'blocked' as const
        : edgeAttention(proposedSatisfaction, verification);
      const change = edgeChange(actual, proposed);
      const labels = edgeStatusLabels(
        edge.kind,
        change,
        attention,
        verification,
        dependencyCycle,
      );
      return {
        edgeId,
        kind: edge.kind,
        sourceNodeId: edge.sourceNodeId,
        targetNodeId: edge.targetNodeId,
        declarations: { actual, proposed },
        change,
        satisfaction: { actual: actualSatisfaction, proposed: proposedSatisfaction },
        verification,
        attention,
        statusLabels: labels,
      };
    });
}

function addUnresolvedFacts(
  accumulators: Map<string, UnresolvedAccumulator>,
  facts: readonly RelationFact[],
  side: 'actual' | 'proposed',
): void {
  for (const fact of facts) {
    if (fact.targetNodeId !== null) continue;
    const targetNodeId = localPreviewViewModelNodeId(fact.targetKind, fact.targetOwnerId);
    const key = directedRelationId(fact.kind, fact.declaredByNodeId, targetNodeId);
    const relation = accumulators.get(key) ?? {
      kind: fact.kind,
      declaredByNodeId: fact.declaredByNodeId,
      targetOwnerId: fact.targetOwnerId,
      targetKind: fact.targetKind,
      targetNodeId,
      actual: null,
      proposed: null,
    };
    relation[side] = fact;
    accumulators.set(key, relation);
  }
}

function unresolvedChange(
  actual: string | null,
  proposed: string | null,
): LocalPreviewGraphEdgeChangeV1 {
  if (actual === null) return 'added';
  if (proposed === null) return 'removed';
  return actual === proposed ? 'preserved' : 'changed';
}

function buildUnresolvedRelations(
  actualFacts: readonly RelationFact[],
  proposedFacts: readonly RelationFact[],
  registryIndex: VerifiedPinnedRegistryIndexV1 | null | undefined,
): readonly LocalPreviewGraphUnresolvedRelationV1[] {
  const accumulators = new Map<string, UnresolvedAccumulator>();
  addUnresolvedFacts(accumulators, actualFacts, 'actual');
  addUnresolvedFacts(accumulators, proposedFacts, 'proposed');
  return [...accumulators.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([relationId, relation]): LocalPreviewGraphUnresolvedRelationV1 => {
      const verification = factsVerification([
        ...(relation.actual ? [relation.actual] : []),
        ...(relation.proposed ? [relation.proposed] : []),
      ]);
      const attention = verification === 'core-unverified'
        ? 'warning' as const
        : relation.proposed?.diagnosticCode === 'DEPENDENCY_MISSING'
          || relation.proposed?.diagnosticCode === 'RELEASE_INELIGIBLE'
          ? 'blocked' as const
          : 'none' as const;
      const declaredAs = (relation.proposed ?? relation.actual)?.declaredAs;
      return {
        relationId,
        kind: relation.kind,
        declaredByNodeId: relation.declaredByNodeId,
        targetOwnerId: relation.targetOwnerId,
        targetKind: relation.targetKind,
        targetNodeId: relation.targetNodeId,
        targetLabel: localPreviewViewModelNodeLabel(relation.targetKind, relation.targetOwnerId, null, registryIndex),
        ...(declaredAs && { declaredAs }),
        ranges: {
          actual: relation.actual?.range ?? null,
          proposed: relation.proposed?.range ?? null,
        },
        change: unresolvedChange(
          relation.actual?.range ?? null,
          relation.proposed?.range ?? null,
        ),
        verification,
        attention,
      };
    });
}

type GraphStateIndex = Readonly<{
  actualPackages: ReadonlyMap<string, NonNullable<LocalPreviewProposalStateV1['actual']>['packages'][number]>;
  proposedPackages: ReadonlyMap<string, LocalPreviewProposalStateV1['packages'][number]>;
}>;

/** First item per ID, as `find` over the list returns it. */
function firstById<Item extends Readonly<{ id: string }>>(
  items: readonly Item[],
): Map<string, Item> {
  const byId = new Map<string, Item>();
  for (const item of items) if (!byId.has(item.id)) byId.set(item.id, item);
  return byId;
}

const graphStateIndexes = new WeakMap<LocalPreviewProposalStateV1, GraphStateIndex>();

/** Per-node lookups into the proposal state, built once per state. */
export function graphStateIndex(state: LocalPreviewProposalStateV1): GraphStateIndex {
  const cached = graphStateIndexes.get(state);
  if (cached !== undefined) return cached;
  const index: GraphStateIndex = {
    actualPackages: firstById(state.actual?.packages ?? []),
    proposedPackages: firstById(state.packages),
  };
  // A state that is not frozen may still change, so only a frozen one keeps its index.
  if (Object.isFrozen(state)) graphStateIndexes.set(state, index);
  return index;
}

function diagnosticAttention(
  diagnostics: readonly LocalPreviewActualDiagnosticV1[],
): LocalPreviewGraphAttentionV1 {
  if (diagnostics.some(({ effect }) => effect === 'blocking')) {
    return 'blocked';
  }
  return diagnostics.length > 0 ? 'warning' : 'none';
}

function packageAvailabilityAttention(
  availability: LocalPreviewProposedPackageV1['availability'] | null,
): LocalPreviewGraphAttentionV1 {
  if (availability === null || availability === 'available') return 'none';
  return availability === 'unresolved' ? 'warning' : 'blocked';
}

function attentionRank(attention: LocalPreviewGraphAttentionV1): number {
  return attention === 'conflict' ? 3 : attention === 'blocked' ? 2 : attention === 'warning' ? 1 : 0;
}

function strongestAttention(
  attentions: Iterable<LocalPreviewGraphAttentionV1>,
): LocalPreviewGraphAttentionV1 {
  return [...attentions].sort((left, right) => attentionRank(right) - attentionRank(left))[0]
    ?? 'none';
}

function nodeWarningLabel(
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[],
  availability: LocalPreviewProposedPackageV1['availability'] | null,
): LocalPreviewGraphNodeStatusLabelV1 {
  const categories = new Set(diagnosticCodes.map(
    (code) => localPreviewDiagnosticCategoriesV1[code],
  ));
  if (categories.has('matching')) return 'warning-entry';
  if (categories.has('relation')) return 'warning-relation';
  if (categories.has('content')) return 'warning-content';
  if (categories.has('environment')) return 'warning-environment';
  if (categories.has('coverage')) return 'warning-coverage';
  if (availability === 'unresolved') return 'warning-version';
  return 'warning-unconfirmed';
}

function nodeStatusLabels(
  kind: LocalPreviewGraphNodeViewModelV1['kind'],
  change: LocalPreviewGraphNodeChangeV1,
  actualPresent: boolean,
  proposedPresent: boolean,
  proposedRuntimeStatus: LocalPreviewRuntimeStatusV1 | null,
  hardPinned: boolean,
  attention: LocalPreviewGraphAttentionV1,
  warningLabel: LocalPreviewGraphNodeStatusLabelV1,
): LocalPreviewGraphNodeStatusLabelV1[] {
  const labels: LocalPreviewGraphNodeStatusLabelV1[] = [];
  // The core is the card itself: never installed, added or removed.
  if (kind === 'core') {
    if (proposedRuntimeStatus !== null) labels.push(`runtime-${proposedRuntimeStatus}`);
  } else if (!proposedPresent) {
    labels.push('will-uninstall');
  } else if (!actualPresent) {
    labels.push('installation-prepared');
  } else if (proposedRuntimeStatus !== null) {
    labels.push(`runtime-${proposedRuntimeStatus}`, 'installed');
  }
  if (change === 'version-changed') labels.push('will-change-version');
  if (change === 'settings-changed' && !labels.includes('adjusted')) labels.push('adjusted');
  if (hardPinned) labels.push('version-locked');
  if (attention === 'conflict') labels.push('conflicting');
  if (attention === 'blocked') labels.push('action-required');
  if (attention === 'warning') labels.push(warningLabel);
  return labels;
}

function proposedCycleRelationKeys(
  analysis: LocalPreviewHistoricalRelationAnalysisV1,
): ReadonlySet<string> {
  return new Set(analysis.proposed.cycles.flatMap(({ relations }) => (
    relations.map((relation) => relationFactKey({
      declaredByNodeId: localPreviewViewModelNodeId(
        relation.declaredBy.kind,
        relation.declaredBy.id,
      ),
      targetOwnerId: relation.target.id,
    }))
  )));
}

function proposedRelationDiagnosticCodesByNodeId(
  facts: readonly RelationFact[],
  cycleRelationKeys: ReadonlySet<string>,
): ReadonlyMap<string, readonly LocalPreviewHistoricalRelationDiagnosticCodeV1[]> {
  const codes = new Map<string, Set<LocalPreviewHistoricalRelationDiagnosticCodeV1>>();
  const add = (
    nodeId: string | undefined,
    code: LocalPreviewHistoricalRelationDiagnosticCodeV1,
  ) => {
    if (!nodeId) return;
    const nodeCodes = codes.get(nodeId) ?? new Set();
    nodeCodes.add(code);
    codes.set(nodeId, nodeCodes);
  };

  for (const fact of facts) {
    if (fact.diagnosticCode !== null) {
      add(fact.declaredByNodeId, fact.diagnosticCode);
      add(fact.targetNodeId ?? undefined, fact.diagnosticCode);
    }
    if (cycleRelationKeys.has(relationFactKey(fact))) {
      add(fact.declaredByNodeId, 'DEPENDENCY_CYCLE');
      add(fact.targetNodeId ?? undefined, 'DEPENDENCY_CYCLE');
    }
  }
  return new Map([...codes].map(([nodeId, nodeCodes]) => (
    [nodeId, Object.freeze([...nodeCodes].sort(compareUtf16CodeUnits))] as const
  )));
}

/**
 * Projects one deterministic, layout-engine-independent graph from the
 * proposed installation set. Runtime entry switches are presentation facts;
 * they never select nodes or relation declarations. Actual state supplies
 * before-values and unrecorded source packages awaiting cleanup.
 */
export function createLocalPreviewGraphViewModelV1(
  input: LocalPreviewGraphViewModelInputV1,
): LocalPreviewGraphViewModelV1 {
  // The diff already resolved membership, versions and switch status on both sides.
  assertLocalPreviewViewModelProfileV1('graphNodes', input.diff.nodes.length);
  const relationAnalysis = input.registryIndex
    ? analyzeLocalPreviewHistoricalRelationsV1({
        state: input.state,
        registryIndex: input.registryIndex,
      })
    : null;
  const visibleNodeIds = new Set(input.diff.nodes.flatMap(({ kind, id, change }) => (
    change === 'removed' ? [] : [localPreviewViewModelNodeId(kind, id)]
  )));
  for (const packageId of input.sourceOnlyPackageIds ?? []) {
    visibleNodeIds.add(localPreviewViewModelNodeId('package', packageId));
  }
  const actualFacts = visibleRelationFacts(relationAnalysis?.actual.relations ?? [], visibleNodeIds);
  const proposedFacts = visibleRelationFacts(relationAnalysis?.proposed.relations ?? [], visibleNodeIds);
  assertLocalPreviewViewModelProfileV1(
    'graphRelationFactsPerSide',
    actualFacts.length,
  );
  assertLocalPreviewViewModelProfileV1(
    'graphRelationFactsPerSide',
    proposedFacts.length,
  );
  const cycleRelationKeys = relationAnalysis
    ? proposedCycleRelationKeys(relationAnalysis)
    : new Set<string>();
  const edges = buildEdges(
    actualFacts,
    proposedFacts,
    cycleRelationKeys,
  );
  const unresolvedRelations = buildUnresolvedRelations(
    actualFacts,
    proposedFacts,
    input.registryIndex,
  );
  const relationCodesByNodeId = proposedRelationDiagnosticCodesByNodeId(
    proposedFacts,
    cycleRelationKeys,
  );
  const incidentAttention = new Map<string, LocalPreviewGraphAttentionV1[]>();
  for (const edge of edges) {
    for (const nodeId of [edge.sourceNodeId, edge.targetNodeId]) {
      const values = incidentAttention.get(nodeId) ?? [];
      values.push(edge.attention);
      incidentAttention.set(nodeId, values);
    }
  }
  for (const relation of unresolvedRelations) {
    const values = incidentAttention.get(relation.declaredByNodeId) ?? [];
    values.push(relation.attention);
    incidentAttention.set(relation.declaredByNodeId, values);
  }

  const registryLookup = input.registryIndex
    ? pinnedRegistryLookupV1(input.registryIndex.current)
    : null;
  const replacementCodesByOwnerId = localPreviewReplacementNodeCodes(input.replacements?.proposed ?? null);
  const index = graphStateIndex(input.state);
  const nodes = input.diff.nodes
    .filter((diff) => visibleNodeIds.has(localPreviewViewModelNodeId(diff.kind, diff.id)))
    .map((diff): LocalPreviewGraphNodeViewModelV1 => {
    const nodeId = localPreviewViewModelNodeId(diff.kind, diff.id);
    const actual = diff.change !== 'added';
    const proposed = diff.change !== 'removed';
    const membership = { actual, proposed };
    const actualPackage = index.actualPackages.get(diff.id);
    const proposedPackage = index.proposedPackages.get(diff.id);
    const diagnostics = diff.kind === 'core'
      ? input.state.actual?.core?.diagnostics ?? []
      : actualPackage && !proposedPackageSupersedesActualDiagnostics(actualPackage, proposedPackage)
        ? actualPackage.diagnostics : [];
    const packageContent = diff.kind === 'package'
      && diff.beforeVersion !== null
      ? input.packageContent?.get(
        localPreviewPackageContentKeyV1(diff.id, diff.beforeVersion),
      )
      : undefined;
    const contentChangedEntryIds = contentChangedEntries(diff, input.packageContent).map(({ entryId }) => entryId);
    const hasModifiedLocalContent = packageContent?.entries.some(({ proposedContentStatus }) => (
      proposedContentStatus === 'modified-package-content'
    )) ?? false;
    const change = nodeChange(diff, contentChangedEntryIds.length > 0);
    const replacementCodes = proposed ? replacementCodesByOwnerId.get(diff.id) ?? [] : [];
    const proposedCodes = uniqueSortedViewModelText([
      ...diagnostics.map(({ code }) => code),
      ...(relationCodesByNodeId.get(nodeId) ?? []),
      ...(hasModifiedLocalContent ? ['MODIFIED_LOCAL_CONTENT' as const] : []),
      ...replacementCodes,
    ]) as readonly LocalPreviewVerdictDiagnosticCode[];
    const availability = proposedPackage?.availability ?? null;
    const attention = strongestAttention([
      diagnosticAttention(diagnostics),
      // A provider or owner of an in-place replacement that cannot be written blocks.
      replacementCodes.length > 0 ? 'blocked' : 'none',
      hasModifiedLocalContent ? 'warning' : 'none',
      packageAvailabilityAttention(availability),
      ...(incidentAttention.get(nodeId) ?? []),
    ]);
    const labels = [...nodeStatusLabels(
      diff.kind,
      change,
      actual,
      proposed,
      diff.afterRuntimeStatus,
      diff.hardPinned,
      attention,
      nodeWarningLabel(proposedCodes, availability),
    )];
    const registryPackage = diff.kind === 'package'
      ? registryLookup?.registryPackage(diff.id)
      : undefined;
    const coreVersion = input.state.actual?.coreVersion ?? null;
    const latestAvailableVersion = registryPackage?.availability === 'available'
      ? registryPackage.releases.find((release) => {
        if (release.availability !== 'available') return false;
        if (coreVersion === null) return true;
        return releaseSupportsCoreVersion(release, coreVersion);
      })?.version ?? null
      : null;
    const availableUpdateVersion = input.state.actual?.cardContext === 'unsupported-card'
      ? null
      : availablePackageUpdateVersion({
        actualVersion: diff.beforeVersion,
        proposedVersion: diff.afterVersion,
        latestAvailableVersion,
      });
    if (availableUpdateVersion !== null) labels.push('update-available');
    return {
      nodeId,
      kind: diff.kind,
      ownerId: diff.id,
      packageType: proposedPackage?.packageType ?? actualPackage?.packageType ?? null,
      label: localPreviewViewModelNodeLabel(diff.kind, diff.id, proposed ? diff.afterVersion : diff.beforeVersion, input.registryIndex),
      publisherName: registryPackage?.availability === 'available' ? registryPackage.publisher?.currentDisplayName ?? null : null,
      required: diff.kind === 'core',
      canChangeMembership: !input.readOnly && canChangeNodeMembership(diff, membership),
      membership,
      versions: { actual: diff.beforeVersion, proposed: diff.afterVersion },
      availableUpdateVersion,
      runtimeStatus: {
        actual: diff.beforeRuntimeStatus,
        proposed: diff.afterRuntimeStatus,
      },
      availability: {
        actual: actualPackage?.selectedRelease?.availability ?? null,
        proposed: availability,
      },
      change,
      changedEntryCount: new Set([
        ...diff.entries.filter(({ change: entryChange }) => (
          entryChange !== 'unchanged'
        )).map(({ entryId }) => entryId),
        ...contentChangedEntryIds,
      ]).size,
      hardPinned: diff.hardPinned,
      hardExcluded: diff.hardExcluded,
      provenance: diff.provenance,
      attention,
      diagnosticCodes: proposedCodes,
      statusLabels: labels,
    };
    });
  const bundledTargets = new Set(Object.values(input.state.actual?.core?.bundleOwners ?? {})
    .map(localPreviewReplacementTargetKey));
  const labelByOwnerId = new Map(nodes.map(({ ownerId, label }) => [ownerId, label] as const));
  return freezeLocalPreviewViewModel({
    nodes,
    edges,
    unresolvedRelations,
    replacements: createLocalPreviewReplacementTargetsViewModel({
      replacements: input.replacements ?? null,
      readOnly: input.readOnly,
      bundledTargets,
      hasProposedEntry: ({ packageId, entryId }) => {
        const owner = input.state.core?.id === packageId ? input.state.core : index.proposedPackages.get(packageId);
        return !!owner && workshopEntriesById(owner.entries).has(entryId);
      },
      labelOf: (ownerId, version) => labelByOwnerId.get(ownerId) ?? localPreviewViewModelNodeLabel(
        localPreviewRelationTargetKind(ownerId),
        ownerId,
        version,
        input.registryIndex,
      ),
    }),
    verdict: input.verdict,
  });
}
