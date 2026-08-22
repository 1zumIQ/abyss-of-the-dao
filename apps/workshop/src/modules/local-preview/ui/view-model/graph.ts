import type {
  LocalPreviewActualDiagnosticV1,
  LocalPreviewActualPackageV1,
  LocalPreviewDiffV1,
  LocalPreviewHistoricalRelationAnalysisV1,
  LocalPreviewHistoricalRelationDiagnosticCodeV1,
  LocalPreviewHistoricalRelationSatisfactionV1,
  LocalPreviewHistoricalRelationV1,
  LocalPreviewNodeDiffV1,
  LocalPreviewPackageContentInventoryV1,
  LocalPreviewProposalStateV1,
  LocalPreviewProposedPackageV1,
  LocalPreviewVerdictDiagnosticCode,
  LocalPreviewVerdictResultV1,
  VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';
import {
  analyzeLocalPreviewHistoricalRelationsV1,
  localPreviewComponentResolutionEnabled,
} from '@/modules/local-preview/domain';

import { localPreviewDiagnosticPresentationV1 } from './diagnostic-overlay';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  localPreviewEnabledLabel,
  localPreviewViewModelNodeId,
  localPreviewViewModelNodeKey,
  localPreviewViewModelNodeTitle,
  uniqueSortedViewModelText,
  type LocalPreviewViewModelNodeKindV1,
} from './shared';
import { assertLocalPreviewViewModelProfileV1 } from './profile';

export const localPreviewGraphNodeStatusTokensV1 = [
  'actual',
  'proposed',
  'added',
  'removed',
  'changed',
  'conflict',
  'blocked',
] as const;

export type LocalPreviewGraphNodeStatusTokenV1 =
  typeof localPreviewGraphNodeStatusTokensV1[number];

export type LocalPreviewGraphNodeChangeV1 =
  | 'preserved'
  | 'added'
  | 'removed'
  | 'version-changed'
  | 'settings-changed';

export type LocalPreviewGraphNodeApplicationEffectV1 = 'none' | 'remove';

export type LocalPreviewGraphAttentionV1 =
  | 'none'
  | 'warning'
  | 'blocked'
  | 'conflict';

export type LocalPreviewGraphSideActivityV1 =
  | 'absent'
  | 'active'
  | 'inactive'
  | 'unverified';

export type LocalPreviewGraphRelationSatisfactionV1 =
  | 'absent'
  | 'inactive'
  | 'satisfied'
  | 'unsatisfied'
  | 'conflicting'
  | 'unverified';

export type LocalPreviewGraphNodeViewModelV1 = Readonly<{
  nodeId: string;
  kind: LocalPreviewViewModelNodeKindV1;
  ownerId: string;
  packageType: 'dlc' | 'mod' | null;
  title: string;
  required: boolean;
  membership: Readonly<{
    actual: boolean;
    proposed: boolean;
  }>;
  versions: Readonly<{
    actual: string | null;
    proposed: string | null;
  }>;
  enabled: Readonly<{
    actual: boolean | null;
    proposed: boolean | null;
  }>;
  activity: Readonly<{
    actual: LocalPreviewGraphSideActivityV1;
    proposed: LocalPreviewGraphSideActivityV1;
  }>;
  availability: Readonly<{
    actual: string | null;
    proposed: LocalPreviewProposedPackageV1['availability'] | null;
  }>;
  change: LocalPreviewGraphNodeChangeV1;
  applicationEffect: LocalPreviewGraphNodeApplicationEffectV1;
  changedEntryCount: number;
  hardPinned: boolean;
  hardExcluded: boolean;
  provenance: LocalPreviewProposedPackageV1['provenance'] | null;
  attention: LocalPreviewGraphAttentionV1;
  blocked: boolean;
  diagnosticCodes: readonly LocalPreviewVerdictDiagnosticCode[];
  statusTokens: readonly LocalPreviewGraphNodeStatusTokenV1[];
  statusLabels: readonly string[];
  accessibleText: string;
}>;

export type LocalPreviewGraphRelationDeclarationV1 = Readonly<{
  declaredByNodeId: string;
  targetNodeId: string;
  range: string;
}>;

export type LocalPreviewGraphEdgeChangeV1 =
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
  activity: Readonly<{
    actual: LocalPreviewGraphSideActivityV1;
    proposed: LocalPreviewGraphSideActivityV1;
  }>;
  satisfaction: Readonly<{
    actual: LocalPreviewGraphRelationSatisfactionV1;
    proposed: LocalPreviewGraphRelationSatisfactionV1;
  }>;
  verification: 'verified' | 'core-unverified';
  attention: LocalPreviewGraphAttentionV1;
  statusLabels: readonly string[];
  accessibleText: string;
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
  accessibleText: string;
}>;

export type LocalPreviewGraphInactiveComponentV1 = Readonly<{
  nodeId: string;
  ownerId: string;
  title: string;
  version: string;
  accessibleText: string;
}>;

export type LocalPreviewGraphViewModelV1 = Readonly<{
  nodes: readonly LocalPreviewGraphNodeViewModelV1[];
  edges: readonly LocalPreviewGraphEdgeViewModelV1[];
  unresolvedRelations: readonly LocalPreviewGraphUnresolvedRelationV1[];
  inactiveComponents: readonly LocalPreviewGraphInactiveComponentV1[];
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
    accessibleText: string;
  }>;
}>;

export type LocalPreviewGraphViewModelInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  diff: LocalPreviewDiffV1;
  verdict: LocalPreviewVerdictResultV1;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
}>;

type GraphSideNode = Readonly<{
  nodeId: string;
  kind: LocalPreviewViewModelNodeKindV1;
  ownerId: string;
  version: string | null;
  enabled: boolean | null;
  activityEnabled: boolean | null;
  packageType: 'dlc' | 'mod' | null;
  availability: string | null;
  required: boolean;
  diagnostics: readonly LocalPreviewActualDiagnosticV1[];
  /** The source-backed side owns the one physical host observation for a non-reviewed group. */
  implementationObservation: 'custom' | 'unavailable' | null;
}>;

type RelationFact = Readonly<{
  kind: 'dependency' | 'conflict';
  declaredByNodeId: string;
  targetOwnerId: string;
  targetNodeId: string | null;
  targetKind: LocalPreviewViewModelNodeKindV1;
  range: string;
  activity: Exclude<LocalPreviewGraphSideActivityV1, 'absent'>;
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
      enabled: component.enabled,
      activityEnabled: localPreviewComponentResolutionEnabled(component),
      packageType: null,
      availability: null,
      required: component.required,
      diagnostics: component.diagnostics,
      implementationObservation:
        component.implementation?.role === 'source'
        && component.implementation.observation.kind !== 'reviewed'
          ? component.implementation.observation.kind
          : null,
    })),
    ...state.actual.packages.map((pkg): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('package', pkg.id),
      kind: 'package',
      ownerId: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      enabled: pkg.enabled,
      activityEnabled: pkg.enabled,
      packageType: pkg.packageType,
      availability: pkg.selectedRelease?.availability ?? null,
      required: false,
      diagnostics: pkg.diagnostics,
      implementationObservation: null,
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
      enabled: component.enabled,
      activityEnabled: localPreviewComponentResolutionEnabled(component),
      packageType: null,
      availability: null,
      required: component.required,
      diagnostics: [],
      implementationObservation:
        component.implementation?.role === 'source'
        && component.implementation.observation.kind !== 'reviewed'
          ? component.implementation.observation.kind
          : null,
    })),
    ...state.packages.map((pkg): GraphSideNode => ({
      nodeId: localPreviewViewModelNodeId('package', pkg.id),
      kind: 'package',
      ownerId: pkg.id,
      version: pkg.version,
      enabled: pkg.enabled,
      activityEnabled: pkg.enabled,
      packageType: pkg.packageType,
      availability: pkg.availability,
      required: false,
      diagnostics: [],
      implementationObservation: null,
    })),
  ];
}

function sideActivity(node: GraphSideNode | undefined): LocalPreviewGraphSideActivityV1 {
  if (!node) return 'absent';
  return node.activityEnabled === true
    ? 'active'
    : node.activityEnabled === false
      ? 'inactive'
      : 'unverified';
}

function nodeChange(
  diff: LocalPreviewNodeDiffV1,
  hasContentChanges: boolean,
): LocalPreviewGraphNodeChangeV1 {
  if (diff.change === 'added') return 'added';
  if (diff.change === 'removed') return 'removed';
  if (diff.change === 'version-changed') return 'version-changed';
  return diff.enabledChanged
    || hasContentChanges
    || diff.entries.some(({ change }) => change !== 'unchanged')
    ? 'settings-changed'
    : 'preserved';
}

function nodeApplicationEffect(
  state: LocalPreviewProposalStateV1,
  kind: LocalPreviewViewModelNodeKindV1,
  ownerId: string,
): LocalPreviewGraphNodeApplicationEffectV1 {
  const owner = kind === 'component'
    ? state.components.find(({ id }) => id === ownerId)
    : state.packages.find(({ id }) => id === ownerId);
  return owner?.enabled === true
    && owner.entries.length > 0
    && owner.entries.every(({ enabled }) => enabled === false)
    ? 'remove'
    : 'none';
}

function nodeTitle(
  node: GraphSideNode,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): string {
  if (node.implementationObservation === 'custom') {
    return '角色池 Regex（本地自定义）';
  }
  if (node.implementationObservation === 'unavailable') {
    return '角色池 Regex（本地状态待处理）';
  }
  return localPreviewViewModelNodeTitle(
    node.kind,
    node.ownerId,
    node.version,
    index,
  );
}

function accessibleNodeTitle(
  node: GraphSideNode,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): string {
  const title = nodeTitle(node, index);
  if (title !== node.ownerId) return title;
  return node.kind === 'package' ? '未识别的扩展' : '未识别的角色卡组件';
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
    activity: relation.activity,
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

/**
 * Finds the dependency subgraph selected on one proposal side. Every active
 * package or component is a root. The source-backed owner of a non-reviewed
 * implementation is also visible for physical content inspection, without
 * claiming that either reviewed implementation is active. Disabled targets
 * remain visible when an active dependency points at them, but their inactive
 * declarations do not expand the closure any further.
 */
function visibleDependencyNodeIds(
  nodes: ReadonlyMap<string, GraphSideNode>,
  facts: readonly RelationFact[],
): ReadonlySet<string> {
  const visibleNodeIds = new Set<string>();
  const pendingNodeIds: string[] = [];
  for (const [nodeId, node] of nodes) {
    if (sideActivity(node) === 'active') {
      visibleNodeIds.add(nodeId);
      pendingNodeIds.push(nodeId);
    } else if (node.implementationObservation !== null) {
      visibleNodeIds.add(nodeId);
    }
  }

  const dependenciesBySource = new Map<string, RelationFact[]>();
  for (const fact of facts) {
    if (fact.kind !== 'dependency' || fact.activity !== 'active') continue;
    const dependencies = dependenciesBySource.get(fact.declaredByNodeId) ?? [];
    dependencies.push(fact);
    dependenciesBySource.set(fact.declaredByNodeId, dependencies);
  }

  for (let index = 0; index < pendingNodeIds.length; index += 1) {
    const nodeId = pendingNodeIds[index]!;
    for (const dependency of dependenciesBySource.get(nodeId) ?? []) {
      if (
        dependency.targetNodeId === null
        || visibleNodeIds.has(dependency.targetNodeId)
      ) {
        continue;
      }
      visibleNodeIds.add(dependency.targetNodeId);
      pendingNodeIds.push(dependency.targetNodeId);
    }
  }
  return visibleNodeIds;
}

function inactiveComponents(
  nodes: ReadonlyMap<string, GraphSideNode>,
  visibleNodeIds: ReadonlySet<string>,
  index: VerifiedPinnedRegistryIndexV1 | null | undefined,
): readonly LocalPreviewGraphInactiveComponentV1[] {
  return [...nodes.values()]
    .filter((node) => (
      node.kind === 'component'
      && sideActivity(node) === 'inactive'
      && !visibleNodeIds.has(node.nodeId)
    ))
    .sort((left, right) => compareViewModelText(left.nodeId, right.nodeId))
    .map((node) => {
      if (node.version === null) {
        throw new TypeError('A proposed CardComponent must have an exact version');
      }
      const title = nodeTitle(node, index);
      return {
        nodeId: node.nodeId,
        ownerId: node.ownerId,
        title,
        version: node.version,
        accessibleText: `${accessibleNodeTitle(node, index)}，版本 ${node.version}，未启用`,
      };
    });
}

function visibleRelationFacts(
  facts: readonly RelationFact[],
  visibleNodeIds: ReadonlySet<string>,
): readonly RelationFact[] {
  return facts.filter((fact) => {
    if (!visibleNodeIds.has(fact.declaredByNodeId)) return false;
    if (fact.kind === 'dependency') {
      return fact.activity === 'active'
        && (
          fact.targetNodeId === null
          || visibleNodeIds.has(fact.targetNodeId)
        );
    }
    return fact.targetNodeId !== null && visibleNodeIds.has(fact.targetNodeId);
  });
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
    if (!edges.has(coordinates.key)) {
      assertLocalPreviewViewModelProfileV1('graphEdges', edges.size + 1);
    }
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

function factsActivity(
  facts: readonly RelationFact[],
): LocalPreviewGraphSideActivityV1 {
  if (facts.length === 0) return 'absent';
  if (facts.some(({ activity }) => activity === 'active')) return 'active';
  if (facts.some(({ activity }) => activity === 'unverified')) return 'unverified';
  return 'inactive';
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
  return 'inactive';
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
  activity: LocalPreviewGraphSideActivityV1,
  attention: LocalPreviewGraphAttentionV1,
  verification: LocalPreviewGraphEdgeViewModelV1['verification'],
  dependencyCycle: boolean,
): readonly string[] {
  const labels: string[] = [];
  if (change === 'added') labels.push(kind === 'dependency' ? '新增依赖' : '新增冲突声明');
  if (change === 'removed') labels.push(kind === 'dependency' ? '移除依赖' : '移除冲突声明');
  if (change === 'changed') labels.push('关系已调整');
  if (activity === 'inactive') {
    labels.push(kind === 'dependency' ? '依赖未生效' : '冲突声明未生效');
  }
  if (verification === 'core-unverified') labels.push('角色卡关系待确认');
  if (dependencyCycle) labels.push('依赖形成循环');
  if (attention === 'conflict') labels.push('存在冲突');
  if (attention === 'blocked') labels.push('需要处理');
  if (attention === 'warning' && labels.length === 0) labels.push('关系待确认');
  if (labels.length === 0) labels.push(kind === 'dependency' ? '依赖关系' : '冲突关系');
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
  accessibleTitleByNodeId: ReadonlyMap<string, string>,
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
      const actualActivity = factsActivity(actualFactsForEdge);
      const proposedActivity = factsActivity(proposedFactsForEdge);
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
        proposedActivity,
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
        activity: { actual: actualActivity, proposed: proposedActivity },
        satisfaction: { actual: actualSatisfaction, proposed: proposedSatisfaction },
        verification,
        attention,
        statusLabels: labels,
        accessibleText: `${edge.kind === 'dependency' ? '依赖' : '冲突'}：${accessibleTitleByNodeId.get(edge.sourceNodeId) ?? '未识别的关系来源'} 与 ${accessibleTitleByNodeId.get(edge.targetNodeId) ?? '未识别的关系目标'}；${labels.join('；')}`,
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
    if (!accumulators.has(key)) {
      assertLocalPreviewViewModelProfileV1(
        'graphUnresolvedRelations',
        accumulators.size + 1,
      );
    }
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
  accessibleTitleByNodeId: ReadonlyMap<string, string>,
): readonly LocalPreviewGraphUnresolvedRelationV1[] {
  const accumulators = new Map<string, UnresolvedAccumulator>();
  addUnresolvedFacts(accumulators, actualFacts, 'actual');
  addUnresolvedFacts(accumulators, proposedFacts, 'proposed');
  return [...accumulators.entries()]
    .sort(([left], [right]) => compareViewModelText(left, right))
    .map(([relationId, relation]): LocalPreviewGraphUnresolvedRelationV1 => {
      const proposedActivity = relation.proposed === null
        ? 'absent' as const
        : relation.proposed.activity;
      const verification = factsVerification([
        ...(relation.actual ? [relation.actual] : []),
        ...(relation.proposed ? [relation.proposed] : []),
      ]);
      const attention = verification === 'core-unverified'
        || proposedActivity === 'unverified'
        ? 'warning' as const
        : relation.proposed?.diagnosticCode === 'DEPENDENCY_MISSING'
          ? 'blocked' as const
          : 'none' as const;
      const sourceTitle = accessibleTitleByNodeId.get(relation.declaredByNodeId)
        ?? '未识别的关系来源';
      const targetTitle = relation.kind === 'dependency'
        ? '未识别的依赖目标'
        : '未识别的冲突目标';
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
        accessibleText: `${sourceTitle} 的${relation.kind === 'dependency' ? '依赖' : '冲突'}关系指向${targetTitle}；${attention === 'blocked' ? '需要处理' : '关系待确认'}`,
      };
    });
}

function proposedPackageRetainsActualDiagnostics(
  actual: LocalPreviewActualPackageV1,
  proposed: LocalPreviewProposedPackageV1 | undefined,
): boolean {
  if (!proposed || !actual.selectedRelease) return false;
  return proposed.version === actual.selectedRelease.version
    && proposed.artifactSha256 === actual.selectedRelease.artifactSha256
    && proposed.availability === actual.selectedRelease.availability;
}

function proposedNodeDiagnosticCodes(
  diff: LocalPreviewNodeDiffV1,
  state: LocalPreviewProposalStateV1,
): readonly LocalPreviewVerdictDiagnosticCode[] {
  if (!state.actual) return [];
  if (diff.kind === 'component') {
    return state.actual.components.find(({ id }) => id === diff.id)
      ?.diagnostics.map(({ code }) => code) ?? [];
  }
  const actual = state.actual.packages.find(({ id }) => id === diff.id);
  const proposed = state.packages.find(({ id }) => id === diff.id);
  return actual && proposedPackageRetainsActualDiagnostics(actual, proposed)
    ? actual.diagnostics.map(({ code }) => code)
    : [];
}

function diagnosticAttention(
  diagnostics: readonly LocalPreviewActualDiagnosticV1[],
): LocalPreviewGraphAttentionV1 {
  if (diagnostics.some(({ effect }) => effect === 'blocking' || effect === 'no-verdict')) {
    return 'blocked';
  }
  return diagnostics.some(({ effect }) => effect === 'warning') ? 'warning' : 'none';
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
): string {
  const categories = new Set(diagnosticCodes.map(
    (code) => localPreviewDiagnosticPresentationV1[code].category,
  ));
  if (categories.has('matching')) return '条目待确认';
  if (categories.has('relation')) return '关系需留意';
  if (categories.has('content')) return '内容需留意';
  if (categories.has('environment')) return '环境需留意';
  if (categories.has('coverage')) return '检查范围有限';
  if (availability === 'unresolved') return '版本待确认';
  return '关系待确认';
}

function nodeStatusLabels(
  kind: LocalPreviewViewModelNodeKindV1,
  change: LocalPreviewGraphNodeChangeV1,
  enabled: boolean | null,
  hardPinned: boolean,
  attention: LocalPreviewGraphAttentionV1,
  warningLabel: string,
): readonly string[] {
  const labels: string[] = [];
  if (change === 'added') labels.push(kind === 'package' ? '准备安装' : '准备加入');
  if (change === 'removed') labels.push('将移除');
  if (change === 'version-changed') labels.push('将更换版本');
  if (change === 'settings-changed') labels.push(enabled === false ? '停用' : '已调整');
  if (change === 'preserved') {
    labels.push(kind === 'package'
      ? enabled === false ? '已停用' : '已安装'
      : enabled === false ? '组件已停用' : '组件已启用');
  }
  if (hardPinned) labels.push('版本已锁定');
  if (attention === 'conflict') labels.push('存在冲突');
  if (attention === 'blocked') labels.push('需要处理');
  if (attention === 'warning') labels.push(warningLabel);
  return Object.freeze(labels);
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

/**
 * Projects one deterministic, layout-engine-independent graph from the
 * proposed side's active package and component selection. Actual state only
 * supplies before-values for proposed-visible nodes. The verified Index
 * supplies public relation facts; no local body enters it.
 */
export function createLocalPreviewGraphViewModelV1(
  input: LocalPreviewGraphViewModelInputV1,
): LocalPreviewGraphViewModelV1 {
  assertLocalPreviewViewModelProfileV1('graphNodes', input.diff.nodes.length);
  assertLocalPreviewViewModelProfileV1(
    'diagnostics',
    new Set(input.verdict.diagnosticCodes).size,
  );
  const actualNodes = new Map(actualSideNodes(input.state).map((node) => (
    [node.nodeId, node] as const
  )));
  const proposedNodes = new Map(proposedSideNodes(input.state).map((node) => (
    [node.nodeId, node] as const
  )));
  assertLocalPreviewViewModelProfileV1('graphNodes', actualNodes.size);
  assertLocalPreviewViewModelProfileV1('graphNodes', proposedNodes.size);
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
  const visibleNodeIds = visibleDependencyNodeIds(
    proposedNodes,
    allProposedFacts,
  );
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
  const representativeByNodeId = new Map(
    [...actualNodes].filter(([nodeId]) => visibleNodeIds.has(nodeId)),
  );
  for (const [nodeId, node] of proposedNodes) {
    if (visibleNodeIds.has(nodeId)) representativeByNodeId.set(nodeId, node);
  }
  const accessibleTitleByNodeId = new Map([...representativeByNodeId].map(
    ([nodeId, node]) => [nodeId, accessibleNodeTitle(node, input.registryIndex)] as const,
  ));
  const cycleRelationKeys = relationAnalysis
    ? proposedCycleRelationKeys(relationAnalysis)
    : new Set<string>();
  const edges = buildEdges(
    actualFacts,
    proposedFacts,
    cycleRelationKeys,
    accessibleTitleByNodeId,
  );
  const unresolvedRelations = buildUnresolvedRelations(
    actualFacts,
    proposedFacts,
    accessibleTitleByNodeId,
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
      ? input.packageContent?.get(`${diff.id}\u0000${diff.beforeVersion}`)
      : undefined;
    const contentChangedEntryIds = packageContent
      ?.entries.filter(({ contentChangedFromActual }) => contentChangedFromActual)
      .map(({ entryId }) => entryId) ?? [];
    const hasModifiedLocalContent = packageContent?.entries.some(({ proposedContentStatus }) => (
      proposedContentStatus === 'modified-package-content'
    )) ?? false;
    const change = nodeChange(diff, contentChangedEntryIds.length > 0);
    const applicationEffect = nodeApplicationEffect(input.state, diff.kind, diff.id);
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
      ? input.state.packages.find(({ id }) => id === diff.id)?.availability ?? null
      : null;
    const attention = strongestAttention([
      diff.kind === 'component'
        ? diagnosticAttention(actual?.diagnostics ?? [])
        : diagnosticAttention(proposedDiagnostics),
      hasModifiedLocalContent ? 'warning' : 'none',
      packageAvailabilityAttention(availability),
      ...(incidentAttention.get(nodeId) ?? []),
    ]);
    const labels = nodeStatusLabels(
      diff.kind,
      change,
      proposed?.enabled ?? null,
      diff.hardPinned,
      attention,
      nodeWarningLabel(proposedCodes, availability),
    );
    return {
      nodeId,
      kind: diff.kind,
      ownerId: diff.id,
      packageType: representative.packageType,
      title: nodeTitle(representative, input.registryIndex),
      required: representative.required,
      membership: { actual: actual !== undefined, proposed: proposed !== undefined },
      versions: { actual: actual?.version ?? null, proposed: proposed?.version ?? null },
      enabled: { actual: actual?.enabled ?? null, proposed: proposed?.enabled ?? null },
      activity: { actual: sideActivity(actual), proposed: sideActivity(proposed) },
      availability: {
        actual: actual?.availability ?? null,
        proposed: availability,
      },
      change,
      applicationEffect,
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
      accessibleText: `${accessibleNodeTitle(representative, input.registryIndex)}，${labels.join('，')}${applicationEffect === 'remove' ? '，应用后移除' : ''}，调整后${localPreviewEnabledLabel(proposed?.enabled ?? null)}`,
    };
    });
  const projectedInactiveComponents = inactiveComponents(
    proposedNodes,
    visibleNodeIds,
    input.registryIndex,
  );
  const summary = {
    nodeCount: nodes.length,
    edgeCount: edges.length,
    addedNodes: nodes.filter(({ change }) => change === 'added').length,
    removedNodes: nodes.filter(({ change }) => change === 'removed').length,
    changedNodes: nodes.filter(({ change }) => (
      change === 'version-changed' || change === 'settings-changed'
    )).length,
    conflictNodes: nodes.filter(({ attention }) => attention === 'conflict').length,
    blockedNodes: nodes.filter(({ blocked }) => blocked).length,
    unresolvedRelations: unresolvedRelations.length,
    accessibleText: `依赖图共 ${nodes.length} 个节点、${edges.length} 条关系；准备加入 ${nodes.filter(({ change }) => change === 'added').length} 项，将移除 ${nodes.filter(({ change }) => change === 'removed').length} 项，已调整 ${nodes.filter(({ change }) => change === 'version-changed' || change === 'settings-changed').length} 项，需要处理 ${nodes.filter(({ blocked }) => blocked).length} 项`,
  };
  return freezeLocalPreviewViewModel({
    nodes,
    edges,
    unresolvedRelations,
    inactiveComponents: projectedInactiveComponents,
    verdict: input.verdict,
    summary,
  }) as LocalPreviewGraphViewModelV1;
}
