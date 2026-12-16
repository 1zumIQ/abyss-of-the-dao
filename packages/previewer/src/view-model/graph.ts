import type {
  LocalPreviewDiffV1,
  LocalPreviewHistoricalRelationAnalysisV1,
  LocalPreviewHistoricalRelationDiagnosticCodeV1,
  LocalPreviewHistoricalRelationSatisfactionV1,
  LocalPreviewHistoricalRelationV1,
  LocalPreviewNodeDiffV1,
} from '@daoyuan/previewer/domain';
import type {
  LocalPreviewActualDiagnosticV1,
  LocalPreviewAvailableComponentV1,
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
import type { WorkshopPackageType } from '@daoyuan/content/workshop-identity';
import { analyzeLocalPreviewHistoricalRelationsV1 } from '@daoyuan/previewer/domain';
import { localPreviewPackageContentKeyV1 } from '@daoyuan/previewer/domain/package-release-content';
import { localPreviewRuntimeStatusV1 } from '@daoyuan/previewer/domain/actual-state';

import { localPreviewDiagnosticCategoriesV1 } from './diagnostic-overlay';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeLabel,
  type LocalPreviewViewModelNodeLabelV1,
  localPreviewViewModelNodeId,
  localPreviewViewModelNodeKey,
  uniqueSortedViewModelText,
  type LocalPreviewViewModelNodeKindV1,
} from './shared';
import { assertLocalPreviewViewModelProfileV1 } from './profile';
import { availablePackageUpdateVersion } from './package-update';

type LocalPreviewGraphNodeStatusTokenV1 =
  | 'actual'
  | 'proposed'
  | 'added'
  | 'removed'
  | 'changed'
  | 'conflict'
  | 'blocked';

/**
 * Locale-free ids for the status labels a node can carry; the UI owns the
 * wording. `update-available` pairs with `availableUpdateVersion`.
 */
export const localPreviewGraphNodeStatusLabelsV1 = [
  'switch-prepared',
  'will-switch',
  'runtime-enabled',
  'runtime-mixed',
  'runtime-disabled',
  'runtime-unknown',
  'role-pool-current',
  'will-deactivate',
  'will-uninstall',
  'activation-prepared',
  'installation-prepared',
  'activated',
  'installed',
  'will-change-version',
  'adjusted',
  'version-locked',
  'conflicting',
  'action-required',
  'warning-entry',
  'warning-relation',
  'warning-content',
  'warning-environment',
  'warning-coverage',
  'warning-version',
  'warning-unconfirmed',
  'update-available',
] as const;

type LocalPreviewGraphNodeStatusLabelV1 =
  typeof localPreviewGraphNodeStatusLabelsV1[number];

/** Locale-free ids for the status labels a relation edge can carry. */
export const localPreviewGraphEdgeStatusLabelsV1 = [
  'dependency-added',
  'conflict-added',
  'dependency-removed',
  'conflict-removed',
  'relation-changed',
  'core-unverified',
  'dependency-cycle',
  'conflicting',
  'action-required',
  'relation-unconfirmed',
  'dependency',
  'conflict',
] as const;

type LocalPreviewGraphEdgeStatusLabelV1 =
  typeof localPreviewGraphEdgeStatusLabelsV1[number];

type LocalPreviewGraphNodeChangeV1 =
  | 'preserved'
  | 'added'
  | 'removed'
  | 'version-changed'
  | 'settings-changed';

type LocalPreviewGraphAttentionV1 =
  | 'none'
  | 'warning'
  | 'blocked'
  | 'conflict';

type LocalPreviewGraphSidePresenceV1 =
  | 'absent'
  | 'installed'
  | 'unverified';

type LocalPreviewGraphRelationSatisfactionV1 =
  | 'absent'
  | 'satisfied'
  | 'unsatisfied'
  | 'conflicting'
  | 'unverified';

export type LocalPreviewGraphNodeViewModelV1 = Readonly<{
  nodeId: string;
  kind: LocalPreviewViewModelNodeKindV1;
  ownerId: string;
  packageType: WorkshopPackageType | null;
  componentRole: 'ordinary' | 'role-pool' | null;
  label: LocalPreviewViewModelNodeLabelV1;
  /**
   * A MOD publisher's name as the Registry publishes it, from their Discord account; null for DLC, components and
   * a MOD the Registry does not list.
   */
  publisherName: string | null;
  required: boolean;
  canChangeMembership: boolean;
  membership: Readonly<{
    actual: boolean;
    proposed: boolean;
  }>;
  versions: Readonly<{
    actual: string | null;
    proposed: string | null;
  }>;
  availableUpdateVersion: string | null;
  runtimeStatus: Readonly<{
    actual: LocalPreviewRuntimeStatusV1 | null;
    proposed: LocalPreviewRuntimeStatusV1 | null;
  }>;
  availability: Readonly<{
    actual: string | null;
    proposed: LocalPreviewProposedPackageV1['availability'] | null;
  }>;
  change: LocalPreviewGraphNodeChangeV1;
  changedEntryCount: number;
  hardPinned: boolean;
  hardExcluded: boolean;
  provenance: LocalPreviewProposedPackageV1['provenance'] | null;
  attention: LocalPreviewGraphAttentionV1;
  blocked: boolean;
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[];
  statusTokens: readonly LocalPreviewGraphNodeStatusTokenV1[];
  statusLabels: readonly LocalPreviewGraphNodeStatusLabelV1[];
}>;

type LocalPreviewGraphRelationDeclarationV1 = Readonly<{
  declaredByNodeId: string;
  targetNodeId: string;
  range: string;
}>;

type LocalPreviewGraphEdgeChangeV1 =
  | 'preserved'
  | 'added'
  | 'removed'
  | 'changed';

export type LocalPreviewGraphEdgeViewModelV1 = Readonly<{
  edgeId: string;
  kind: 'dependency' | 'conflict';
  sourceNodeId: string;
  targetNodeId: string;
  declarations: Readonly<{
    actual: readonly LocalPreviewGraphRelationDeclarationV1[];
    proposed: readonly LocalPreviewGraphRelationDeclarationV1[];
  }>;
  change: LocalPreviewGraphEdgeChangeV1;
  presence: Readonly<{
    actual: LocalPreviewGraphSidePresenceV1;
    proposed: LocalPreviewGraphSidePresenceV1;
  }>;
  satisfaction: Readonly<{
    actual: LocalPreviewGraphRelationSatisfactionV1;
    proposed: LocalPreviewGraphRelationSatisfactionV1;
  }>;
  verification: 'verified' | 'core-unverified';
  attention: LocalPreviewGraphAttentionV1;
  statusLabels: readonly LocalPreviewGraphEdgeStatusLabelV1[];
}>;

export type LocalPreviewGraphUnresolvedRelationV1 = Readonly<{
  relationId: string;
  kind: 'dependency' | 'conflict';
  declaredByNodeId: string;
  targetOwnerId: string;
  targetKind: LocalPreviewViewModelNodeKindV1;
  targetNodeId: string;
  ranges: Readonly<{
    actual: string | null;
    proposed: string | null;
  }>;
  change: LocalPreviewGraphEdgeChangeV1;
  verification: 'verified' | 'core-unverified';
  attention: LocalPreviewGraphAttentionV1;
}>;

export type LocalPreviewGraphComponentChoiceV1 = Readonly<{
  nodeId: string;
  ownerId: string;
  label: LocalPreviewViewModelNodeLabelV1;
  version: string;
  action: 'activate' | 'switch-role-pool';
  actionable: boolean;
}>;

export type LocalPreviewGraphViewModelV1 = Readonly<{
  nodes: readonly LocalPreviewGraphNodeViewModelV1[];
  edges: readonly LocalPreviewGraphEdgeViewModelV1[];
  unresolvedRelations: readonly LocalPreviewGraphUnresolvedRelationV1[];
  componentChoices: readonly LocalPreviewGraphComponentChoiceV1[];
  verdict: LocalPreviewVerdictResultV1;
  summary: Readonly<{
    nodeCount: number;
    edgeCount: number;
    addedNodes: number;
    removedNodes: number;
    changedNodes: number;
    conflictNodes: number;
    blockedNodes: number;
    unresolvedRelations: number;
    componentsToActivate: number;
    rolePoolSwitches: number;
    packagesToInstall: number;
    componentsToDeactivate: number;
    packagesToUninstall: number;
  }>;
}>;

type LocalPreviewGraphViewModelInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  /** Captured, unrecorded packages whose pending cleanup remains inspectable. */
  sourceOnlyPackageIds?: readonly string[];
  diff: LocalPreviewDiffV1;
  verdict: LocalPreviewVerdictResultV1;
  readOnly: boolean;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
}>;

type GraphSideNode = Readonly<{
  nodeId: string;
  kind: LocalPreviewViewModelNodeKindV1;
  ownerId: string;
  version: string | null;
  runtimeStatus: LocalPreviewRuntimeStatusV1;
  packageType: WorkshopPackageType | null;
  availability: string | null;
  required: boolean;
  componentRole: 'ordinary' | 'role-pool' | null;
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
}>;

type RelationFact = Readonly<{
  kind: 'dependency' | 'conflict';
  declaredByNodeId: string;
  targetOwnerId: string;
  targetNodeId: string | null;
  targetKind: LocalPreviewViewModelNodeKindV1;
  range: string;
  presence: Exclude<LocalPreviewGraphSidePresenceV1, 'absent'>;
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
  targetKind: LocalPreviewViewModelNodeKindV1;
  targetNodeId: string;
  actual: RelationFact | null;
  proposed: RelationFact | null;
};

function actualSideNodes(state: LocalPreviewProposalStateV1): readonly GraphSideNode[] {
  if (!state.actual) return [];
  return [
    ...state.actual.components.map((component): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('component', component.id),
      kind: 'component',
      ownerId: component.id,
      version: component.version,
      runtimeStatus: localPreviewRuntimeStatusV1(component.entries),
      packageType: null,
      availability: null,
      required: component.required,
      componentRole: component.implementation == null ? 'ordinary' : 'role-pool',
      diagnostics: component.diagnostics,
    })),
    ...state.actual.packages.map((pkg): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('package', pkg.id),
      kind: 'package',
      ownerId: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      packageType: pkg.packageType,
      availability: pkg.selectedRelease?.availability ?? null,
      required: false,
      componentRole: null,
      diagnostics: pkg.diagnostics,
    })),
  ];
}

function proposedSideNodes(state: LocalPreviewProposalStateV1): readonly GraphSideNode[] {
  return [
    ...state.components.map((component): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('component', component.id),
      kind: 'component',
      ownerId: component.id,
      version: component.version,
      runtimeStatus: localPreviewRuntimeStatusV1(component.entries),
      packageType: null,
      availability: null,
      required: component.required,
      componentRole: component.implementation == null ? 'ordinary' : 'role-pool',
      diagnostics: [],
    })),
    ...state.packages.map((pkg): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('package', pkg.id),
      kind: 'package',
      ownerId: pkg.id,
      version: pkg.version,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      packageType: pkg.packageType,
      availability: pkg.availability,
      required: false,
      componentRole: null,
      diagnostics: [],
    })),
  ];
}

function nodeChange(
  diff: LocalPreviewNodeDiffV1,
  hasContentChanges: boolean,
): LocalPreviewGraphNodeChangeV1 {
  if (diff.change === 'added') return 'added';
  if (diff.change === 'removed') return 'removed';
  if (diff.change === 'version-changed') return 'version-changed';
  return diff.runtimeStatusChanged
    || diff.installationOwnershipChanged
    || hasContentChanges
    || diff.entries.some(({ change }) => change !== 'unchanged')
    ? 'settings-changed'
    : 'preserved';
}

function nodeLabel(
  node: GraphSideNode,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): LocalPreviewViewModelNodeLabelV1 {
  return localPreviewViewModelNodeLabel(
    node.kind,
    node.ownerId,
    node.version,
    index,
  );
}

function relationFacts(
  relations: readonly LocalPreviewHistoricalRelationV1[],
  nodeIdByOwnerId: ReadonlyMap<string, string>,
): readonly RelationFact[] {
  return relations.map((relation): RelationFact => ({
    kind: relation.kind,
    declaredByNodeId: localPreviewViewModelNodeId(
      relation.declaredBy.kind,
      relation.declaredBy.id,
    ),
    targetOwnerId: relation.target.id,
    targetNodeId: nodeIdByOwnerId.get(relation.target.id) ?? null,
    targetKind: relation.target.kind,
    range: relation.range,
    presence: relation.presence,
    satisfaction: relation.satisfaction,
    verification: relation.verification,
    diagnosticCode: relation.diagnosticCode,
  })).sort((left, right) => (
    compareViewModelText(left.kind, right.kind)
    || compareViewModelText(left.declaredByNodeId, right.declaredByNodeId)
    || compareViewModelText(left.targetOwnerId, right.targetOwnerId)
    || compareViewModelText(left.range, right.range)
  ));
}

function componentChoices(
  candidates: readonly LocalPreviewAvailableComponentV1[],
  selectedComponentIds: ReadonlySet<string>,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): readonly LocalPreviewGraphComponentChoiceV1[] {
  return [...candidates]
    .filter(({ id }) => !selectedComponentIds.has(id))
    .sort((left, right) => compareViewModelText(left.id, right.id))
    .map((candidate) => {
      const node: GraphSideNode = {
        nodeId: localPreviewViewModelNodeId('component', candidate.id),
        kind: 'component',
        ownerId: candidate.id,
        version: candidate.version,
        runtimeStatus: 'unknown',
        packageType: null,
        availability: null,
        required: candidate.required,
        componentRole: candidate.implementation == null ? 'ordinary' : 'role-pool',
        diagnostics: [],
      };
      const label = nodeLabel(node, index);
      const action = candidate.implementation == null
        ? 'activate' as const
        : 'switch-role-pool' as const;
      const actionable = candidate.addressable;
      return {
        nodeId: node.nodeId,
        ownerId: node.ownerId,
        label,
        version: candidate.version,
        action,
        actionable,
      };
    });
}

function visibleRelationFacts(
  facts: readonly RelationFact[],
  visibleNodeIds: ReadonlySet<string>,
): readonly RelationFact[] {
  return facts
    .filter(({ declaredByNodeId }) => visibleNodeIds.has(declaredByNodeId))
    .map((fact) => {
      // Both sides describe the proposed-visible graph. A previously missing
      // target may now exist; keep the old satisfaction on that same edge.
      const targetNodeId = localPreviewViewModelNodeId(fact.targetKind, fact.targetOwnerId);
      return { ...fact, targetNodeId: visibleNodeIds.has(targetNodeId) ? targetNodeId : null };
    })
    .filter((fact) => fact.kind === 'dependency' || fact.targetNodeId !== null);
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
  };
}

function edgeCoordinates(fact: RelationFact): Readonly<{
  key: string;
  sourceNodeId: string;
  targetNodeId: string;
}> {
  if (fact.targetNodeId === null) {
    throw new TypeError('A graph edge must target a visible node');
  }
  if (fact.kind === 'dependency') {
    return {
      key: `dependency:${fact.declaredByNodeId}->${fact.targetNodeId}`,
      sourceNodeId: fact.declaredByNodeId,
      targetNodeId: fact.targetNodeId,
    };
  }
  const [sourceNodeId, targetNodeId] = [fact.declaredByNodeId, fact.targetNodeId]
    .sort(compareViewModelText) as [string, string];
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

function sortFacts(facts: readonly RelationFact[]): readonly RelationFact[] {
  return Object.freeze([...facts].sort((left, right) => (
    compareViewModelText(left.declaredByNodeId, right.declaredByNodeId)
    || compareViewModelText(left.targetOwnerId, right.targetOwnerId)
    || compareViewModelText(left.range, right.range)
  )));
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
      && declaration.range === other.range;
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

function factsPresence(
  facts: readonly RelationFact[],
): LocalPreviewGraphSidePresenceV1 {
  if (facts.length === 0) return 'absent';
  if (facts.some(({ presence }) => presence === 'installed')) return 'installed';
  return 'unverified';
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
    .sort(([left], [right]) => compareViewModelText(left, right))
    .map(([edgeId, edge]): LocalPreviewGraphEdgeViewModelV1 => {
      const actualFactsForEdge = sortFacts(edge.actual);
      const proposedFactsForEdge = sortFacts(edge.proposed);
      const actual = declarationsForFacts(actualFactsForEdge);
      const proposed = declarationsForFacts(proposedFactsForEdge);
      const actualPresence = factsPresence(actualFactsForEdge);
      const proposedPresence = factsPresence(proposedFactsForEdge);
      const actualSatisfaction = graphSatisfaction(actualFactsForEdge);
      const proposedSatisfaction = graphSatisfaction(proposedFactsForEdge);
      const verification = factsVerification([
        ...actualFactsForEdge,
        ...proposedFactsForEdge,
      ]);
      const dependencyCycle = proposedFactsForEdge.some((fact) => (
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
        presence: { actual: actualPresence, proposed: proposedPresence },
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
    const key = `${fact.kind}:${fact.declaredByNodeId}->${targetNodeId}`;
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
): readonly LocalPreviewGraphUnresolvedRelationV1[] {
  const accumulators = new Map<string, UnresolvedAccumulator>();
  addUnresolvedFacts(accumulators, actualFacts, 'actual');
  addUnresolvedFacts(accumulators, proposedFacts, 'proposed');
  return [...accumulators.entries()]
    .sort(([left], [right]) => compareViewModelText(left, right))
    .map(([relationId, relation]): LocalPreviewGraphUnresolvedRelationV1 => {
      const proposedPresence = relation.proposed === null
        ? 'absent' as const
        : relation.proposed.presence;
      const verification = factsVerification([
        ...(relation.actual ? [relation.actual] : []),
        ...(relation.proposed ? [relation.proposed] : []),
      ]);
      const attention = verification === 'core-unverified'
        || proposedPresence === 'unverified'
        ? 'warning' as const
        : relation.proposed?.diagnosticCode === 'DEPENDENCY_MISSING'
          ? 'blocked' as const
          : 'none' as const;
      return {
        relationId,
        kind: relation.kind,
        declaredByNodeId: relation.declaredByNodeId,
        targetOwnerId: relation.targetOwnerId,
        targetKind: relation.targetKind,
        targetNodeId: relation.targetNodeId,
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
  actualComponents: ReadonlyMap<string, NonNullable<LocalPreviewProposalStateV1['actual']>['components'][number]>;
  actualPackages: ReadonlyMap<string, NonNullable<LocalPreviewProposalStateV1['actual']>['packages'][number]>;
  availableComponents: ReadonlyMap<string, NonNullable<LocalPreviewProposalStateV1['actual']>['availableComponents'][number]>;
  proposedPackages: ReadonlyMap<string, LocalPreviewProposalStateV1['packages'][number]>;
  hardExclusions: ReadonlySet<string>;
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
function graphStateIndex(state: LocalPreviewProposalStateV1): GraphStateIndex {
  const cached = graphStateIndexes.get(state);
  if (cached !== undefined) return cached;
  const index: GraphStateIndex = {
    actualComponents: firstById(state.actual?.components ?? []),
    actualPackages: firstById(state.actual?.packages ?? []),
    availableComponents: firstById(state.actual?.availableComponents ?? []),
    proposedPackages: firstById(state.packages),
    hardExclusions: new Set(state.hardExclusions),
  };
  // A state that is not frozen may still change, so only a frozen one keeps its index.
  if (Object.isFrozen(state)) graphStateIndexes.set(state, index);
  return index;
}

function proposedNodeDiagnosticCodes(
  diff: LocalPreviewNodeDiffV1,
  state: LocalPreviewProposalStateV1,
): readonly LocalPreviewVerdictDiagnosticCode[] {
  if (!state.actual) return [];
  const index = graphStateIndex(state);
  if (diff.kind === 'component') {
    return index.actualComponents.get(diff.id)
      ?.diagnostics.map(({ code }) => code) ?? [];
  }
  const actual = index.actualPackages.get(diff.id);
  const proposed = index.proposedPackages.get(diff.id);
  return actual && !proposedPackageSupersedesActualDiagnostics(actual, proposed)
    ? actual.diagnostics.map(({ code }) => code)
    : [];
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
  componentRole: GraphSideNode['componentRole'],
  componentReplacement: boolean,
  change: LocalPreviewGraphNodeChangeV1,
  actualPresent: boolean,
  proposedPresent: boolean,
  proposedRuntimeStatus: LocalPreviewRuntimeStatusV1 | null,
  hardPinned: boolean,
  attention: LocalPreviewGraphAttentionV1,
  warningLabel: LocalPreviewGraphNodeStatusLabelV1,
): LocalPreviewGraphNodeStatusLabelV1[] {
  const labels: LocalPreviewGraphNodeStatusLabelV1[] = [];
  if (kind === 'component' && componentRole === 'role-pool') {
    if (componentReplacement || !actualPresent || !proposedPresent) {
      labels.push(proposedPresent ? 'switch-prepared' : 'will-switch');
    } else if (proposedRuntimeStatus !== null) {
      labels.push(`runtime-${proposedRuntimeStatus}`, 'role-pool-current');
    }
  } else if (!proposedPresent) {
    labels.push(kind === 'component' ? 'will-deactivate' : 'will-uninstall');
  } else if (!actualPresent) {
    labels.push(kind === 'component' ? 'activation-prepared' : 'installation-prepared');
  } else if (proposedRuntimeStatus !== null) {
    labels.push(
      `runtime-${proposedRuntimeStatus}`,
      kind === 'component' ? 'activated' : 'installed',
    );
  }
  if (change === 'version-changed') labels.push('will-change-version');
  if (change === 'settings-changed' && !labels.includes('adjusted')) labels.push('adjusted');
  if (hardPinned) labels.push('version-locked');
  if (attention === 'conflict') labels.push('conflicting');
  if (attention === 'blocked') labels.push('action-required');
  if (attention === 'warning') labels.push(warningLabel);
  return labels;
}

function nodeStatusTokens(
  actual: boolean,
  proposed: boolean,
  change: LocalPreviewGraphNodeChangeV1,
  attention: LocalPreviewGraphAttentionV1,
): readonly LocalPreviewGraphNodeStatusTokenV1[] {
  const tokens: LocalPreviewGraphNodeStatusTokenV1[] = [];
  if (actual) tokens.push('actual');
  if (proposed) tokens.push('proposed');
  if (change === 'added') tokens.push('added');
  if (change === 'removed') tokens.push('removed');
  if (change === 'version-changed' || change === 'settings-changed') tokens.push('changed');
  if (attention === 'conflict') tokens.push('conflict', 'blocked');
  if (attention === 'blocked') tokens.push('blocked');
  return Object.freeze(tokens);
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
    [nodeId, Object.freeze([...nodeCodes].sort(compareViewModelText))] as const
  )));
}

function assertDiffCoversState(
  diff: LocalPreviewDiffV1,
  actualNodes: ReadonlyMap<string, GraphSideNode>,
  proposedNodes: ReadonlyMap<string, GraphSideNode>,
): void {
  const diffKeys = new Set(diff.nodes.map(({ kind, id }) => (
    localPreviewViewModelNodeKey(kind, id)
  )));
  const stateKeys = new Set([...actualNodes.values(), ...proposedNodes.values()].map((node) => (
    localPreviewViewModelNodeKey(node.kind, node.ownerId)
  )));
  if (
    diffKeys.size !== stateKeys.size
    || [...stateKeys].some((key) => !diffKeys.has(key))
  ) {
    throw new TypeError('Local preview diff does not cover the proposal state');
  }
}

function canChangeNodeMembership(
  input: LocalPreviewGraphViewModelInputV1,
  node: GraphSideNode,
  proposed: GraphSideNode | undefined,
): boolean {
  if (input.readOnly || proposed === undefined) return false;
  const index = graphStateIndex(input.state);
  if (node.kind === 'package') {
    if (index.hardExclusions.has(node.ownerId)) return false;
    if (index.actualPackages.has(node.ownerId)) return true;
    return index.proposedPackages.get(node.ownerId)?.provenance === 'user';
  }
  const available = index.availableComponents.get(node.ownerId);
  return available !== undefined
    && !available.required
    && available.addressable
    && available.implementation == null;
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
  // The diff carries both sides' nodes, so one assertion covers every node the
  // view model can render; `assertDiffCoversState` below keeps that invariant.
  assertLocalPreviewViewModelProfileV1('graphNodes', input.diff.nodes.length);
  const actualNodes = new Map(actualSideNodes(input.state).map((node) => (
    [node.nodeId, node] as const
  )));
  const proposedNodes = new Map(proposedSideNodes(input.state).map((node) => (
    [node.nodeId, node] as const
  )));
  assertDiffCoversState(input.diff, actualNodes, proposedNodes);

  const nodeIdByOwnerId = new Map<string, string>();
  for (const node of [...actualNodes.values(), ...proposedNodes.values()]) {
    const prior = nodeIdByOwnerId.get(node.ownerId);
    if (prior !== undefined && prior !== node.nodeId) {
      throw new TypeError('Local preview graph owner IDs must be globally unique');
    }
    nodeIdByOwnerId.set(node.ownerId, node.nodeId);
  }
  const relationAnalysis = input.registryIndex
    ? analyzeLocalPreviewHistoricalRelationsV1({
        state: input.state,
        registryIndex: input.registryIndex,
      })
    : null;
  const allActualFacts = relationFacts(
    relationAnalysis?.actual.relations ?? [],
    new Map([...actualNodes.values()].map((node) => [node.ownerId, node.nodeId])),
  );
  const allProposedFacts = relationFacts(
    relationAnalysis?.proposed.relations ?? [],
    new Map([...proposedNodes.values()].map((node) => [node.ownerId, node.nodeId])),
  );
  const visibleNodeIds = new Set(proposedNodes.keys());
  for (const packageId of input.sourceOnlyPackageIds ?? []) {
    visibleNodeIds.add(localPreviewViewModelNodeId('package', packageId));
  }
  const actualFacts = visibleRelationFacts(allActualFacts, visibleNodeIds);
  const proposedFacts = visibleRelationFacts(allProposedFacts, visibleNodeIds);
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
  const nodes = input.diff.nodes
    .filter((diff) => visibleNodeIds.has(localPreviewViewModelNodeId(diff.kind, diff.id)))
    .map((diff): LocalPreviewGraphNodeViewModelV1 => {
    const nodeId = localPreviewViewModelNodeId(diff.kind, diff.id);
    const actual = actualNodes.get(nodeId);
    const proposed = proposedNodes.get(nodeId);
    if (!actual && !proposed) throw new TypeError('Local preview graph node is missing');
    const representative = proposed ?? actual!;
    const packageContent = diff.kind === 'package'
      && diff.beforeVersion !== null
      ? input.packageContent?.get(
        localPreviewPackageContentKeyV1(diff.id, diff.beforeVersion),
      )
      : undefined;
    const contentChangedEntryIds = packageContent
      ?.entries.filter(({ contentChangedFromActual }) => contentChangedFromActual)
      .map(({ entryId }) => entryId) ?? [];
    const hasModifiedLocalContent = packageContent?.entries.some(({ proposedContentStatus }) => (
      proposedContentStatus === 'modified-package-content'
    )) ?? false;
    const change = nodeChange(diff, contentChangedEntryIds.length > 0);
    const proposedActualCodes = proposedNodeDiagnosticCodes(diff, input.state);
    const proposedCodes = uniqueSortedViewModelText([
      ...proposedActualCodes,
      ...(relationCodesByNodeId.get(nodeId) ?? []),
      ...(hasModifiedLocalContent ? ['MODIFIED_LOCAL_CONTENT' as const] : []),
    ]) as readonly LocalPreviewVerdictDiagnosticCode[];
    const proposedDiagnostics = (actual?.diagnostics ?? []).filter(({ code }) => (
      proposedActualCodes.includes(code)
    ));
    const availability = diff.kind === 'package'
      ? graphStateIndex(input.state).proposedPackages.get(diff.id)?.availability ?? null
      : null;
    const attention = strongestAttention([
      diff.kind === 'component'
        ? diagnosticAttention(actual?.diagnostics ?? [])
        : diagnosticAttention(proposedDiagnostics),
      hasModifiedLocalContent ? 'warning' : 'none',
      packageAvailabilityAttention(availability),
      ...(incidentAttention.get(nodeId) ?? []),
    ]);
    const labels = [...nodeStatusLabels(
      diff.kind,
      representative.componentRole,
      diff.replacementFromId != null || diff.replacementToId != null,
      change,
      actual !== undefined,
      proposed !== undefined,
      proposed?.runtimeStatus ?? null,
      diff.hardPinned,
      attention,
      nodeWarningLabel(proposedCodes, availability),
    )];
    const registryPackage = diff.kind === 'package'
      ? registryLookup?.registryPackage(diff.id)
      : undefined;
    const latestAvailableVersion = registryPackage?.availability === 'available'
      ? registryPackage.releases.find((release) => release.availability === 'available')?.version ?? null
      : null;
    const availableUpdateVersion = input.state.actual?.cardContext === 'unsupported-card'
      ? null
      : availablePackageUpdateVersion({
        actualVersion: actual?.version ?? null,
        proposedVersion: proposed?.version ?? null,
        latestAvailableVersion,
      });
    if (availableUpdateVersion !== null) labels.push('update-available');
    return {
      nodeId,
      kind: diff.kind,
      ownerId: diff.id,
      packageType: representative.packageType,
      componentRole: representative.componentRole,
      label: nodeLabel(representative, input.registryIndex),
      publisherName: registryPackage?.availability === 'available' ? registryPackage.publisher?.currentDisplayName ?? null : null,
      required: representative.required,
      canChangeMembership: canChangeNodeMembership(input, representative, proposed),
      membership: { actual: actual !== undefined, proposed: proposed !== undefined },
      versions: { actual: actual?.version ?? null, proposed: proposed?.version ?? null },
      availableUpdateVersion,
      runtimeStatus: {
        actual: actual?.runtimeStatus ?? null,
        proposed: proposed?.runtimeStatus ?? null,
      },
      availability: {
        actual: actual?.availability ?? null,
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
      blocked: attention === 'blocked' || attention === 'conflict',
      diagnosticCodes: proposedCodes,
      statusTokens: nodeStatusTokens(
        actual !== undefined,
        proposed !== undefined,
        change,
        attention,
      ),
      statusLabels: labels,
    };
    });
  const selectedComponentIds = new Set(
    input.state.components.map(({ id }) => id),
  );
  const projectedComponentChoices = componentChoices(
    input.state.actual?.availableComponents ?? [],
    selectedComponentIds,
    input.registryIndex,
  );
  const activatingComponents = input.diff.nodes.filter((node) => (
    node.kind === 'component'
    && node.change === 'added'
    && node.replacementFromId == null
  )).length;
  const switchingRolePool = input.diff.nodes.filter((node) => (
    node.kind === 'component'
    && node.change === 'added'
    && node.replacementFromId != null
  )).length;
  const installingPackages = input.diff.nodes.filter(({ kind, change }) => (
    kind === 'package' && change === 'added'
  )).length;
  const stoppingComponents = input.diff.nodes.filter((node) => (
    node.kind === 'component'
    && node.change === 'removed'
    && node.replacementToId == null
  )).length;
  const uninstallingPackages = input.diff.nodes.filter(({ kind, change }) => (
    kind === 'package' && change === 'removed'
  )).length;
  const summary = {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    addedNodes: input.diff.summary.addedNodes,
    removedNodes: input.diff.summary.removedNodes,
    changedNodes: nodes.filter(({ change }) => (
      change === 'version-changed' || change === 'settings-changed'
    )).length,
    conflictNodes: nodes.filter(({ attention }) => attention === 'conflict').length,
    blockedNodes: nodes.filter(({ blocked }) => blocked).length,
    unresolvedRelations: unresolvedRelations.length,
    componentsToActivate: activatingComponents,
    rolePoolSwitches: switchingRolePool,
    packagesToInstall: installingPackages,
    componentsToDeactivate: stoppingComponents,
    packagesToUninstall: uninstallingPackages,
  };
  return freezeLocalPreviewViewModel({
    nodes,
    edges,
    unresolvedRelations,
    componentChoices: projectedComponentChoices,
    verdict: input.verdict,
    summary,
  }) as LocalPreviewGraphViewModelV1;
}
