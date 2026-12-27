import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import { workshopPublisherIdOf } from '@daoyuan/content/workshop-identity';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewUnifiedDiffViewModelV1,
} from './projection-schema';
import type {
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphUnresolvedRelationV1,
} from './graph';

/**
 * The configuration overview: a client-side fold of the projection's graph for heavy configurations.
 *
 * The overview draws only what needs the user (conflicts, missing requirements, adjustments), the items those
 * build on, and the core. Every other item folds into a group keyed by the drawn items it builds on, so a card
 * with hundreds of MODs reads as a handful of nodes. Focus applies the same fold to one item's neighbourhood.
 * Everything here is locale-free; the UI names groups and items.
 */

/** Where the page reads its configuration from: an imported card file, or the connected Tavern. */
export type ConfigurationSurface = 'file' | 'tavern';

/** The three kinds of item the rail counts: the card's one core, DLC and MODs. */
export type ConfigurationItemTypeV1 = 'core' | 'dlc' | 'mod';

/**
 * One status per item, in priority order: needs action, changed, partly or not running, inactive, fine.
 * Category bars read these; the "Needs you" categories use their own predicates below.
 */
export type ConfigurationItemStatusV1 = 'action' | 'changed' | 'warning' | 'inactive' | 'ok';

/** Why an item is drawn in the overview rather than folded into a group. */
export type ConfigurationOverviewItemReasonV1 =
  | 'all'
  | 'action'
  | 'changed'
  | 'pinned'
  | 'core'
  | 'requirement'
  | 'conflict'
  | 'hub'
  | 'single';

export type ConfigurationOverviewItemNodeV1 = Readonly<{
  kind: 'item';
  id: string;
  node: LocalPreviewGraphNodeViewModelV1;
  type: ConfigurationItemTypeV1;
  status: ConfigurationItemStatusV1;
  reason: ConfigurationOverviewItemReasonV1;
  /** Items that declare a dependency on this one, in the whole graph. */
  dependentCount: number;
  /** What the item requires that is not selected. */
  missing: readonly ConfigurationMissingRequirementV1[];
}>;

export type ConfigurationGroupCountsV1 = Readonly<{
  enabled: number;
  mixed: number;
  disabled: number;
  unknown: number;
  updates: number;
  warnings: number;
}>;

export type ConfigurationOverviewGroupNodeV1 = Readonly<{
  kind: 'group';
  id: string;
  type: ConfigurationItemTypeV1;
  /** The drawn items every member builds on; empty when the members build on nothing drawn. */
  anchorNodeIds: readonly string[];
  /** Whether every member depends directly on the anchors and on nothing else. */
  direct: boolean;
  memberNodeIds: readonly string[];
  counts: ConfigurationGroupCountsV1;
  /** One tone for the group wherever it is drawn or listed. */
  status: Extract<ConfigurationItemStatusV1, 'warning' | 'ok'>;
  publisherCount: number;
}>;

/** A dependency whose target is not part of the configuration: drawn as a dashed stub. */
export type ConfigurationOverviewMissingNodeV1 = Readonly<{
  kind: 'missing';
  id: string;
  targetNodeId: string;
  targetOwnerId: string;
  targetKind: LocalPreviewGraphUnresolvedRelationV1['targetKind'];
  requiredByNodeIds: readonly string[];
  ranges: readonly string[];
}>;

export type ConfigurationOverviewNodeV1 =
  | ConfigurationOverviewItemNodeV1
  | ConfigurationOverviewGroupNodeV1
  | ConfigurationOverviewMissingNodeV1;

export type ConfigurationOverviewEdgeKindV1 = 'dependency' | 'conflict' | 'bundle' | 'missing';

export type ConfigurationOverviewEdgeV1 = Readonly<{
  id: string;
  kind: ConfigurationOverviewEdgeKindV1;
  /** Dependent side for dependencies, bundles and missing stubs; either side for conflicts. */
  sourceId: string;
  targetId: string;
  change: LocalPreviewGraphEdgeViewModelV1['change'];
  attention: LocalPreviewGraphEdgeViewModelV1['attention'];
  range: string | null;
  /** Members a bundle stands for; 1 for every other edge. */
  memberCount: number;
}>;

export type ConfigurationOverviewV1 = Readonly<{
  nodes: readonly ConfigurationOverviewNodeV1[];
  edges: readonly ConfigurationOverviewEdgeV1[];
  /** Each graph node's visible representative: itself, a group or its enclosing core. */
  representativeByNodeId: ReadonlyMap<string, string>;
  /** Graph items the overview stands for. */
  itemCount: number;
  /** Graph items needing action. */
  actionCount: number;
  folded: boolean;
}>;

export type ConfigurationFocusDepthV1 = 1 | 2 | 'all';

export type ConfigurationOverviewOptionsV1 = Readonly<{
  /** Installed built-ins are drawn inside their core when it is in view. */
  builtinNodeIds?: ReadonlySet<string>;
  /** Items always drawn, such as the focused item. */
  pinnedNodeIds?: Iterable<string>;
  /** Graphs this small are drawn whole. */
  minimumFoldedNodes?: number;
  /** An unremarkable item that this many folded items depend on is drawn so they can group under it. */
  hubMinimumDependents?: number;
}>;

type ConfigurationGraphInput = Pick<LocalPreviewGraphViewModelV1, 'nodes' | 'edges' | 'unresolvedRelations'>;

const DEFAULT_MINIMUM_FOLDED_NODES = 16;
const DEFAULT_HUB_MINIMUM_DEPENDENTS = 8;

const TYPE_ORDER: Readonly<Record<ConfigurationItemTypeV1, number>> = { core: 0, dlc: 1, mod: 2 };

export function configurationItemType(node: Pick<LocalPreviewGraphNodeViewModelV1, 'kind' | 'packageType'>): ConfigurationItemTypeV1 {
  if (node.kind === 'core') return 'core';
  return node.packageType === 'mod' ? 'mod' : 'dlc';
}

/** A requirement of the proposed version that is not selected; one only the installed version had needs nothing. */
export type ConfigurationMissingRequirementV1 = LocalPreviewGraphUnresolvedRelationV1 & Readonly<{
  ranges: Readonly<{ proposed: string }>;
}>;

export function isConfigurationMissingRequirement(
  relation: LocalPreviewGraphUnresolvedRelationV1,
): relation is ConfigurationMissingRequirementV1 {
  return relation.kind === 'dependency' && relation.ranges.proposed !== null && relation.attention !== 'none';
}

/** Whether the item cannot stay as proposed: it conflicts, or something it needs is wrong. */
export function configurationItemBlocked({ attention }: Pick<LocalPreviewGraphNodeViewModelV1, 'attention'>): boolean {
  return attention === 'blocked' || attention === 'conflict';
}

function needsAction(
  node: LocalPreviewGraphNodeViewModelV1,
  unresolved: ReadonlyMap<string, readonly LocalPreviewGraphUnresolvedRelationV1[]>,
): boolean {
  return configurationItemBlocked(node)
    || (unresolved.get(node.nodeId) ?? []).some(isConfigurationMissingRequirement);
}

export function configurationItemChanged(node: LocalPreviewGraphNodeViewModelV1): boolean {
  return node.change !== 'preserved'
    || node.changedEntryCount > 0
    || node.hardPinned
    || node.hardExcluded;
}

export function configurationItemInactive(node: LocalPreviewGraphNodeViewModelV1): boolean {
  return !node.membership.proposed || node.runtimeStatus.proposed === 'disabled';
}

function itemWarning(node: LocalPreviewGraphNodeViewModelV1): boolean {
  return node.attention === 'warning' || node.runtimeStatus.proposed === 'mixed';
}

function unresolvedByDeclarer(
  graph: ConfigurationGraphInput,
): ReadonlyMap<string, readonly LocalPreviewGraphUnresolvedRelationV1[]> {
  const byNode = new Map<string, LocalPreviewGraphUnresolvedRelationV1[]>();
  for (const relation of graph.unresolvedRelations) {
    const list = byNode.get(relation.declaredByNodeId) ?? [];
    list.push(relation);
    byNode.set(relation.declaredByNodeId, list);
  }
  return byNode;
}

function statusOf(
  node: LocalPreviewGraphNodeViewModelV1,
  unresolved: ReadonlyMap<string, readonly LocalPreviewGraphUnresolvedRelationV1[]>,
): ConfigurationItemStatusV1 {
  if (needsAction(node, unresolved)) return 'action';
  if (configurationItemChanged(node)) return 'changed';
  if (configurationItemInactive(node)) return 'inactive';
  if (itemWarning(node)) return 'warning';
  return 'ok';
}

/** Status of every graph item, by node id. */
export function configurationItemStatuses(graph: ConfigurationGraphInput): ReadonlyMap<string, ConfigurationItemStatusV1> {
  const unresolved = unresolvedByDeclarer(graph);
  return new Map(graph.nodes.map((node) => [node.nodeId, statusOf(node, unresolved)] as const));
}

export type ConfigurationChecksSummaryV1 = Readonly<{
  /** The blocking findings. */
  blocked: readonly LocalPreviewDiagnosticOverlayViewModelV1['items'][number][];
  /** The items needing action that no blocking finding names, in graph order. */
  unnamed: readonly LocalPreviewGraphNodeViewModelV1[];
  /** What to resolve before saving: the blocking findings and the unnamed items. */
  toResolve: number;
  /** What the Checks tab counts: what to resolve, else every finding. */
  badgeCount: number;
  /** Items needing nothing from the user. */
  needNothing: number;
  total: number;
  /** Whether the overview folds the items that need nothing into groups. */
  folded: boolean;
}>;

/** What Checks lists first and what its badge, the verdict and the summary count: one partition for all of them. */
export function configurationChecksSummary(
  graph: ConfigurationGraphInput,
  overlay: Pick<LocalPreviewDiagnosticOverlayViewModelV1, 'items'>,
  statuses: ReadonlyMap<string, ConfigurationItemStatusV1> = configurationItemStatuses(graph),
): ConfigurationChecksSummaryV1 {
  const blocked = overlay.items.filter(({ severity }) => severity === 'blocked');
  const named = new Set(blocked.flatMap(({ nodeIds }) => nodeIds));
  const action = graph.nodes.filter(({ nodeId }) => statuses.get(nodeId) === 'action');
  const unnamed = action.filter(({ nodeId }) => !named.has(nodeId));
  const toResolve = blocked.length + unnamed.length;
  return {
    blocked,
    unnamed,
    toResolve,
    badgeCount: toResolve || overlay.items.length,
    needNothing: graph.nodes.length - action.length,
    total: graph.nodes.length,
    folded: graph.nodes.length > DEFAULT_MINIMUM_FOLDED_NODES,
  };
}

export type ConfigurationGraphIndexV1 = Readonly<{
  nodesById: ReadonlyMap<string, LocalPreviewGraphNodeViewModelV1>;
  requirementsOf: ReadonlyMap<string, readonly string[]>;
  dependentsOf: ReadonlyMap<string, readonly string[]>;
  conflictsOf: ReadonlyMap<string, readonly string[]>;
  /** The declared range between two items, by `configurationRangeKey`; a conflict's reads either way. */
  ranges: ReadonlyMap<string, string>;
}>;

export function configurationRangeKey(sourceId: string, targetId: string): string {
  return `${sourceId}\u0000${targetId}`;
}

/** What each item builds on, what builds on it, what it conflicts with, and the ranges between them. */
export function configurationGraphIndex(graph: Pick<ConfigurationGraphInput, 'nodes' | 'edges'>): ConfigurationGraphIndexV1 {
  const nodesById = new Map(graph.nodes.map((node) => [node.nodeId, node] as const));
  const requirementsOf = new Map<string, string[]>();
  const dependentsOf = new Map<string, string[]>();
  const conflictsOf = new Map<string, string[]>();
  const ranges = new Map<string, string>();
  const pushed = new Map<Map<string, string[]>, Set<string>>();
  const push = (map: Map<string, string[]>, key: string, value: string) => {
    let seen = pushed.get(map);
    if (seen === undefined) {
      seen = new Set();
      pushed.set(map, seen);
    }
    const pair = `${key}\u0000${value}`;
    if (seen.has(pair)) return;
    seen.add(pair);
    const list = map.get(key);
    if (list === undefined) map.set(key, [value]);
    else list.push(value);
  };
  for (const edge of graph.edges) {
    if (!nodesById.has(edge.sourceNodeId) || !nodesById.has(edge.targetNodeId)) continue;
    const range = edgeRange(edge);
    if (range !== null) ranges.set(configurationRangeKey(edge.sourceNodeId, edge.targetNodeId), range);
    if (edge.kind === 'dependency') {
      push(requirementsOf, edge.sourceNodeId, edge.targetNodeId);
      push(dependentsOf, edge.targetNodeId, edge.sourceNodeId);
    } else {
      push(conflictsOf, edge.sourceNodeId, edge.targetNodeId);
      push(conflictsOf, edge.targetNodeId, edge.sourceNodeId);
      if (range !== null) ranges.set(configurationRangeKey(edge.targetNodeId, edge.sourceNodeId), range);
    }
  }
  return { nodesById, requirementsOf, dependentsOf, conflictsOf, ranges };
}

function edgeRange(edge: LocalPreviewGraphEdgeViewModelV1): string | null {
  return edge.declarations.proposed[0]?.range ?? edge.declarations.actual[0]?.range ?? null;
}

function emptyCounts(): { -readonly [Key in keyof ConfigurationGroupCountsV1]: number } {
  return { enabled: 0, mixed: 0, disabled: 0, unknown: 0, updates: 0, warnings: 0 };
}

/** The key a publisher facet groups by: the MOD's publisher ID, `official` for DLC, null for the core. */
export function configurationPublisherKey(node: Pick<LocalPreviewGraphNodeViewModelV1, 'kind' | 'packageType' | 'ownerId'> | 'dlc'): string | null {
  if (node === 'dlc' || node.packageType === 'dlc') return 'official';
  if (node.kind !== 'package') return null;
  return workshopPublisherIdOf(node.ownerId);
}

/**
 * Fold a graph into its overview. Items needing action, changed and pinned items are drawn, with everything they
 * build on and conflict with, and the core. An unremarkable item that many folded items depend on is drawn too.
 * Every other item joins the group of its type whose members reach the same drawn items.
 */
export function foldConfigurationGraph(
  graph: ConfigurationGraphInput,
  options: ConfigurationOverviewOptionsV1 = {},
): ConfigurationOverviewV1 {
  const minimumFoldedNodes = options.minimumFoldedNodes ?? DEFAULT_MINIMUM_FOLDED_NODES;
  const hubMinimumDependents = options.hubMinimumDependents ?? DEFAULT_HUB_MINIMUM_DEPENDENTS;
  const pinned = new Set(options.pinnedNodeIds ?? []);
  const { builtinNodeIds } = options;
  const core = builtinNodeIds?.size ? graph.nodes.find(node => node.kind === 'core') : undefined;
  // Keep built-ins out of mixed stacks of external DLC. They still participate in relation and status calculations.
  if (core && builtinNodeIds) for (const id of builtinNodeIds) pinned.add(id);
  const index = configurationGraphIndex(graph);
  const unresolved = unresolvedByDeclarer(graph);
  const statuses = new Map(graph.nodes.map((node) => [node.nodeId, statusOf(node, unresolved)] as const));
  const sortedNodes = [...graph.nodes].sort((left, right) => compareUtf16CodeUnits(left.nodeId, right.nodeId));
  const folded = sortedNodes.length > minimumFoldedNodes;

  const reasons = new Map<string, ConfigurationOverviewItemReasonV1>();
  if (!folded) {
    for (const node of sortedNodes) reasons.set(node.nodeId, 'all');
  } else {
    for (const node of sortedNodes) {
      const status = statuses.get(node.nodeId);
      if (pinned.has(node.nodeId)) reasons.set(node.nodeId, 'pinned');
      else if (status === 'action') reasons.set(node.nodeId, 'action');
      else if (status === 'changed') reasons.set(node.nodeId, 'changed');
      else if (configurationItemType(node) === 'core') reasons.set(node.nodeId, 'core');
    }
    const closeOverRequirements = (seeds: Iterable<string>) => {
      const queue = [...seeds];
      for (let next = 0; next < queue.length; next += 1) {
        const nodeId = queue[next]!;
        for (const conflict of index.conflictsOf.get(nodeId) ?? []) {
          if (reasons.has(conflict)) continue;
          reasons.set(conflict, 'conflict');
          queue.push(conflict);
        }
        for (const requirement of index.requirementsOf.get(nodeId) ?? []) {
          if (reasons.has(requirement)) continue;
          reasons.set(requirement, 'requirement');
          queue.push(requirement);
        }
      }
    };
    closeOverRequirements(reasons.keys());
    // Hubs: an unremarkable item many folded items depend on, so its dependents can group under it.
    const hubs = sortedNodes.filter((node) => (
      !reasons.has(node.nodeId)
      && (index.dependentsOf.get(node.nodeId) ?? []).filter((id) => !reasons.has(id)).length >= hubMinimumDependents
    ));
    for (const hub of hubs) reasons.set(hub.nodeId, 'hub');
    closeOverRequirements(hubs.map(({ nodeId }) => nodeId));
  }

  // The drawn items a folded item reaches through folded items only.
  const anchorsCache = new Map<string, readonly string[]>();
  const anchorsOf = (nodeId: string, visiting: Set<string>): readonly string[] => {
    const cached = anchorsCache.get(nodeId);
    if (cached) return cached;
    if (visiting.has(nodeId)) return [];
    visiting.add(nodeId);
    const anchors = new Set<string>();
    for (const requirement of index.requirementsOf.get(nodeId) ?? []) {
      if (reasons.has(requirement)) anchors.add(requirement);
      else for (const anchor of anchorsOf(requirement, visiting)) anchors.add(anchor);
    }
    visiting.delete(nodeId);
    const result = [...anchors].sort(compareUtf16CodeUnits);
    anchorsCache.set(nodeId, result);
    return result;
  };

  type GroupDraft = { type: ConfigurationItemTypeV1; anchors: readonly string[]; members: string[] };
  const groupDrafts = new Map<string, GroupDraft>();
  for (const node of sortedNodes) {
    if (reasons.has(node.nodeId)) continue;
    const type = configurationItemType(node);
    const anchors = anchorsOf(node.nodeId, new Set());
    const key = `group:${type}:${anchors.join('+') || 'none'}`;
    const draft = groupDrafts.get(key) ?? { type, anchors, members: [] };
    draft.members.push(node.nodeId);
    groupDrafts.set(key, draft);
  }
  // A group of one is drawn as the item itself.
  for (const [key, draft] of groupDrafts) {
    if (draft.members.length > 1) continue;
    reasons.set(draft.members[0]!, 'single');
    groupDrafts.delete(key);
  }

  const dependentCount = (nodeId: string) => (index.dependentsOf.get(nodeId) ?? []).length;
  const nodes: ConfigurationOverviewNodeV1[] = [];
  const representativeByNodeId = new Map<string, string>();
  for (const node of sortedNodes) {
    const reason = reasons.get(node.nodeId);
    if (reason === undefined) continue;
    representativeByNodeId.set(node.nodeId, node.nodeId);
    nodes.push({
      kind: 'item',
      id: node.nodeId,
      node,
      type: configurationItemType(node),
      status: statuses.get(node.nodeId) ?? 'ok',
      reason,
      dependentCount: dependentCount(node.nodeId),
      missing: (unresolved.get(node.nodeId) ?? []).filter(isConfigurationMissingRequirement),
    });
  }
  const groups = [...groupDrafts.entries()]
    .sort(([left], [right]) => compareUtf16CodeUnits(left, right))
    .map(([id, draft]): ConfigurationOverviewGroupNodeV1 => {
      const counts = emptyCounts();
      const publishers = new Set<string>();
      const anchors = new Set(draft.anchors);
      let direct = true;
      for (const memberId of draft.members) {
        representativeByNodeId.set(memberId, id);
        const member = index.nodesById.get(memberId)!;
        const runtime = member.runtimeStatus.proposed ?? member.runtimeStatus.actual;
        if (runtime === 'enabled') counts.enabled += 1;
        else if (runtime === 'mixed') counts.mixed += 1;
        else if (runtime === 'disabled') counts.disabled += 1;
        else counts.unknown += 1;
        if (member.availableUpdateVersion !== null) counts.updates += 1;
        if (member.attention === 'warning') counts.warnings += 1;
        const publisher = configurationPublisherKey(member);
        if (publisher !== null) publishers.add(publisher);
        const requirements = index.requirementsOf.get(memberId) ?? [];
        if (requirements.some((requirement) => !anchors.has(requirement))) direct = false;
      }
      return {
        kind: 'group',
        id,
        type: draft.type,
        anchorNodeIds: draft.anchors,
        direct,
        memberNodeIds: draft.members,
        counts,
        status: counts.mixed > 0 ? 'warning' : 'ok',
        publisherCount: publishers.size,
      };
    })
    .sort((left, right) => (
      TYPE_ORDER[left.type] - TYPE_ORDER[right.type]
      || right.memberNodeIds.length - left.memberNodeIds.length
      || compareUtf16CodeUnits(left.id, right.id)
    ));
  nodes.push(...groups);

  const edges: ConfigurationOverviewEdgeV1[] = [];
  const sortedEdges = [...graph.edges].sort((left, right) => compareUtf16CodeUnits(left.edgeId, right.edgeId));
  for (const edge of sortedEdges) {
    if (!reasons.has(edge.sourceNodeId) || !reasons.has(edge.targetNodeId)) continue;
    edges.push({
      id: edge.edgeId,
      kind: edge.kind,
      sourceId: edge.sourceNodeId,
      targetId: edge.targetNodeId,
      change: edge.change,
      attention: edge.attention,
      range: edgeRange(edge),
      memberCount: 1,
    });
  }
  // A single item whose requirements are folded reaches its drawn anchors through them.
  for (const node of nodes) {
    if (node.kind !== 'item' || node.reason !== 'single') continue;
    const direct = new Set(index.requirementsOf.get(node.id) ?? []);
    for (const anchor of anchorsOf(node.id, new Set())) {
      if (direct.has(anchor)) continue;
      edges.push({
        id: `bundle:${node.id}->${anchor}`,
        kind: 'bundle',
        sourceId: node.id,
        targetId: anchor,
        change: 'preserved',
        attention: 'none',
        range: null,
        memberCount: 1,
      });
    }
  }
  for (const group of groups) {
    for (const anchor of group.anchorNodeIds) {
      edges.push({
        id: `bundle:${group.id}->${anchor}`,
        kind: 'bundle',
        sourceId: group.id,
        targetId: anchor,
        change: 'preserved',
        attention: 'none',
        range: null,
        memberCount: group.memberNodeIds.length,
      });
    }
  }
  const missing = new Map<string, { relation: ConfigurationMissingRequirementV1; requiredBy: Set<string>; ranges: Set<string> }>();
  const sortedRelations = graph.unresolvedRelations.filter(isConfigurationMissingRequirement).sort((left, right) => compareUtf16CodeUnits(left.relationId, right.relationId));
  for (const relation of sortedRelations) {
    if (!reasons.has(relation.declaredByNodeId)) continue;
    if (index.nodesById.has(relation.targetNodeId)) continue;
    const range = relation.ranges.proposed;
    const entry = missing.get(relation.targetNodeId) ?? { relation, requiredBy: new Set(), ranges: new Set() };
    entry.requiredBy.add(relation.declaredByNodeId);
    entry.ranges.add(range);
    missing.set(relation.targetNodeId, entry);
    edges.push({
      id: `missing:${relation.relationId}`,
      kind: 'missing',
      sourceId: relation.declaredByNodeId,
      targetId: `missing:${relation.targetNodeId}`,
      change: relation.change,
      attention: relation.attention,
      range,
      memberCount: 1,
    });
  }
  for (const [targetNodeId, entry] of missing) {
    nodes.push({
      kind: 'missing',
      id: `missing:${targetNodeId}`,
      targetNodeId,
      targetOwnerId: entry.relation.targetOwnerId,
      targetKind: entry.relation.targetKind,
      requiredByNodeIds: [...entry.requiredBy].sort(compareUtf16CodeUnits),
      ranges: [...entry.ranges].sort(compareUtf16CodeUnits),
    });
  }

  // Only the drawing uses the frame as the endpoint. A group's title, a missing requirement and the inspector
  // still identify the actual package. Edges wholly inside the frame need no line across its children.
  let drawnNodes = nodes;
  let drawnEdges = edges;
  if (core && builtinNodeIds) {
    for (const id of builtinNodeIds) {
      if (index.nodesById.has(id)) representativeByNodeId.set(id, core.nodeId);
    }
    const endpoint = (id: string) => representativeByNodeId.get(id) ?? id;
    drawnNodes = nodes.filter(node => endpoint(node.id) === node.id);
    drawnEdges = edges.flatMap(edge => {
      const sourceId = endpoint(edge.sourceId);
      const targetId = endpoint(edge.targetId);
      return sourceId === targetId ? [] : [{ ...edge, sourceId, targetId }];
    });
    // A conflict with a child can share the same path as a dependency on the core. Paint it on top.
    drawnEdges.sort((a, b) => Number(a.kind === 'conflict') - Number(b.kind === 'conflict'));
  }
  return {
    nodes: drawnNodes,
    edges: drawnEdges,
    representativeByNodeId,
    itemCount: sortedNodes.length,
    actionCount: [...statuses.values()].filter((status) => status === 'action').length,
    folded,
  };
}

/**
 * The items within reach of one item: what it builds on and what builds on it, each followed up to `depth` steps in
 * its own direction, plus what it conflicts with. The result keeps only relations among those items.
 */
export function configurationNeighbourhood(
  graph: ConfigurationGraphInput,
  nodeId: string,
  depth: ConfigurationFocusDepthV1,
  builtinNodeIds?: ReadonlySet<string>,
): ConfigurationGraphInput {
  const index = configurationGraphIndex(graph);
  if (!index.nodesById.has(nodeId)) return { nodes: [], edges: [], unresolvedRelations: [] };
  const limit = depth === 'all' ? Number.POSITIVE_INFINITY : depth;
  // The expanded core and the built-ins it contains share one depth. Absent offers have no graph node.
  const roots = [nodeId];
  if (builtinNodeIds && index.nodesById.get(nodeId)?.kind === 'core') {
    for (const id of builtinNodeIds) if (index.nodesById.has(id)) roots.push(id);
  }
  const included = new Set(roots);
  const walk = (neighbours: ConfigurationGraphIndexV1['requirementsOf']) => {
    let frontier = roots;
    for (let step = 0; step < limit && frontier.length > 0; step += 1) {
      const next: string[] = [];
      for (const id of frontier) {
        for (const neighbour of neighbours.get(id) ?? []) {
          if (included.has(neighbour)) continue;
          included.add(neighbour);
          next.push(neighbour);
        }
      }
      frontier = next;
    }
  };
  walk(index.requirementsOf);
  walk(index.dependentsOf);
  for (const root of roots) {
    for (const conflict of index.conflictsOf.get(root) ?? []) included.add(conflict);
  }
  return {
    nodes: graph.nodes.filter(({ nodeId: id }) => included.has(id)),
    edges: graph.edges.filter(({ sourceNodeId, targetNodeId }) => included.has(sourceNodeId) && included.has(targetNodeId)),
    unresolvedRelations: graph.unresolvedRelations.filter(({ declaredByNodeId }) => included.has(declaredByNodeId)),
  };
}

/** One item's neighbourhood, folded with the item pinned, so its many dependents still read as groups. */
export function focusConfigurationGraph(
  graph: ConfigurationGraphInput,
  nodeId: string,
  depth: ConfigurationFocusDepthV1,
  options: Omit<ConfigurationOverviewOptionsV1, 'pinnedNodeIds'> = {},
): ConfigurationOverviewV1 {
  return foldConfigurationGraph(configurationNeighbourhood(graph, nodeId, depth, options.builtinNodeIds), {
    ...options,
    pinnedNodeIds: [nodeId],
  });
}

export type ConfigurationStatusBarV1 = Readonly<Record<ConfigurationItemStatusV1, number>>;

export type ConfigurationCategoryIdV1 =
  | 'action'
  | 'changed'
  | 'inactive'
  | 'core'
  | 'dlc'
  | 'mod'
  | 'publisher'
  | 'requirement';

export type ConfigurationCategoryV1 = Readonly<{
  id: ConfigurationCategoryIdV1;
  /** Items listed when the category opens, in graph order. */
  nodeIds: readonly string[];
  /** Number shown beside the category: items, or publishers and groups for the two facets. */
  count: number;
  /** Status bar for the type categories. */
  bar: ConfigurationStatusBarV1 | null;
}>;

export type ConfigurationCategoriesV1 = Readonly<{
  needsYou: readonly ConfigurationCategoryV1[];
  byType: readonly ConfigurationCategoryV1[];
  groupedBy: readonly ConfigurationCategoryV1[];
  /** Items per publisher key, for the publisher facet and filter. */
  publishers: ReadonlyMap<string, readonly string[]>;
}>;

/** Counts by status, type and publisher, for the rail. Groups come from the overview. */
export function configurationCategories(
  graph: ConfigurationGraphInput,
  overview: Pick<ConfigurationOverviewV1, 'nodes'>,
  availableDlcs: readonly string[] = [],
): ConfigurationCategoriesV1 {
  const statuses = configurationItemStatuses(graph);
  const nodes = [...graph.nodes].sort((left, right) => compareUtf16CodeUnits(left.nodeId, right.nodeId));
  const ids = (predicate: (node: LocalPreviewGraphNodeViewModelV1) => boolean) => (
    nodes.filter(predicate).map(({ nodeId }) => nodeId)
  );
  const category = (id: ConfigurationCategoryIdV1, nodeIds: readonly string[], withBar: boolean): ConfigurationCategoryV1 => {
    let bar: ConfigurationStatusBarV1 | null = null;
    if (withBar) {
      const counts = { action: 0, changed: 0, warning: 0, inactive: 0, ok: 0 };
      for (const nodeId of nodeIds) counts[statuses.get(nodeId) ?? 'inactive'] += 1;
      bar = counts;
    }
    return { id, nodeIds, count: nodeIds.length, bar };
  };
  const publishers = new Map<string, string[]>();
  function addPublisher(key: string | null, id: string) {
    if (key === null) return;
    const nodeIds = publishers.get(key);
    if (nodeIds === undefined) publishers.set(key, [id]);
    else nodeIds.push(id);
  }
  for (const node of nodes) addPublisher(configurationPublisherKey(node), node.nodeId);
  for (const id of availableDlcs) addPublisher(configurationPublisherKey('dlc'), id);
  const groups = overview.nodes.filter((node) => node.kind === 'group');
  return {
    needsYou: [
      category('action', ids((node) => statuses.get(node.nodeId) === 'action'), false),
      category('changed', ids(configurationItemChanged), false),
      category('inactive', [...ids(configurationItemInactive), ...availableDlcs], false),
    ],
    byType: (['core', 'dlc', 'mod'] as const).map((type) => (
      category(type, [...ids((node) => configurationItemType(node) === type), ...(type === 'dlc' ? availableDlcs : [])], true)
    )),
    groupedBy: [
      { id: 'publisher', nodeIds: [...publishers.values()].flat(), count: publishers.size, bar: null },
      {
        id: 'requirement',
        nodeIds: groups.flatMap((group) => group.memberNodeIds),
        count: groups.length,
        bar: null,
      },
    ],
    publishers,
  };
}

export type ConfigurationEntryTitleV1 = Readonly<{
  entryId: string;
  kind: string;
  title: string;
}>;

/** The title an entry ID carries after its `.<kind>.` segment, or the whole ID. */
export function configurationEntryTitleFromId(entryId: string, kind: string): string {
  const separator = `.${kind}.`;
  const at = entryId.indexOf(separator);
  if (at < 0) return entryId;
  const title = entryId.slice(at + separator.length);
  return title.length > 0 ? title : entryId;
}

/**
 * Entry titles the projection already carries: the entries its adjustments touch. Entries load per item, so the
 * remaining titles join the index as their items' details load.
 */
export function configurationEntryTitlesFromDiff(
  diff: Pick<LocalPreviewUnifiedDiffViewModelV1, 'groups'>,
): ReadonlyMap<string, readonly ConfigurationEntryTitleV1[]> {
  const byNode = new Map<string, ConfigurationEntryTitleV1[]>();
  for (const group of diff.groups) {
    for (const item of group.items) {
      const entries = byNode.get(item.nodeId) ?? [];
      const entryIds = new Set(entries.map(({ entryId }) => entryId));
      for (const entryGroup of item.entryGroups) {
        for (const entry of entryGroup.items) {
          if (entryIds.has(entry.entryId)) continue;
          entryIds.add(entry.entryId);
          entries.push({
            entryId: entry.entryId,
            kind: entry.kind,
            title: configurationEntryTitleFromId(entry.entryId, entry.kind),
          });
        }
      }
      if (entries.length > 0) byNode.set(item.nodeId, entries);
    }
  }
  return byNode;
}

export type ConfigurationSearchScopeV1 = 'item' | 'group' | 'entry';

type ConfigurationSearchRecord = Readonly<{
  scope: ConfigurationSearchScopeV1;
  /** Item node ID, group ID, or the entry's item node ID. */
  targetId: string;
  entryId: string | null;
  kind: string | null;
  title: string;
  normalizedTitle: string;
  /** Extra text matched but not shown as the title, such as the owner ID. */
  normalizedAlias: string;
  status: ConfigurationItemStatusV1 | null;
}>;

export type ConfigurationSearchIndexV1 = Readonly<{
  records: readonly ConfigurationSearchRecord[];
}>;

export type ConfigurationSearchHitV1 = Readonly<{
  scope: ConfigurationSearchScopeV1;
  targetId: string;
  entryId: string | null;
  kind: string | null;
  title: string;
  /** Where the query matched the title, or null when it matched the alias. */
  match: Readonly<{ start: number; end: number }> | null;
}>;

export type ConfigurationSearchResultV1 = Readonly<{
  query: string;
  hits: Readonly<Record<ConfigurationSearchScopeV1, readonly ConfigurationSearchHitV1[]>>;
  totals: Readonly<Record<ConfigurationSearchScopeV1, number>>;
}>;

export function normalizeConfigurationSearchText(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('en');
}

/**
 * A light search index over items, overview groups and the entry titles known so far. Titles come from the UI,
 * which owns the wording for unnamed items and groups.
 */
export function createConfigurationSearchIndex(input: Readonly<{
  graph: ConfigurationGraphInput;
  overview: Pick<ConfigurationOverviewV1, 'nodes'>;
  availableDlcs?: ReadonlyMap<string, string>;
  itemTitle(node: LocalPreviewGraphNodeViewModelV1): string;
  groupTitle(group: ConfigurationOverviewGroupNodeV1): string;
  entries: ReadonlyMap<string, readonly ConfigurationEntryTitleV1[]>;
}>): ConfigurationSearchIndexV1 {
  const statuses = configurationItemStatuses(input.graph);
  const nodeIds = new Set(input.graph.nodes.map(({ nodeId }) => nodeId));
  const records: ConfigurationSearchRecord[] = [];
  function indexItem(targetId: string, kind: ConfigurationItemTypeV1, title: string, alias: string) {
    records.push({
      scope: 'item', targetId, entryId: null, kind, title,
      normalizedTitle: normalizeConfigurationSearchText(title),
      normalizedAlias: normalizeConfigurationSearchText(alias),
      status: statuses.get(targetId) ?? 'inactive',
    });
  }
  for (const node of input.graph.nodes) {
    indexItem(node.nodeId, configurationItemType(node), input.itemTitle(node), node.ownerId);
  }
  for (const [id, title] of input.availableDlcs ?? []) indexItem(id, 'dlc', title, id);
  for (const node of input.overview.nodes) {
    if (node.kind !== 'group') continue;
    const title = input.groupTitle(node);
    records.push({
      scope: 'group',
      targetId: node.id,
      entryId: null,
      kind: node.type,
      title,
      normalizedTitle: normalizeConfigurationSearchText(title),
      normalizedAlias: '',
      status: null,
    });
  }
  for (const [nodeId, entries] of [...input.entries].sort(([left], [right]) => compareUtf16CodeUnits(left, right))) {
    if (!nodeIds.has(nodeId)) continue;
    for (const entry of entries) {
      records.push({
        scope: 'entry',
        targetId: nodeId,
        entryId: entry.entryId,
        kind: entry.kind,
        title: entry.title,
        normalizedTitle: normalizeConfigurationSearchText(entry.title),
        normalizedAlias: normalizeConfigurationSearchText(entry.entryId),
        status: null,
      });
    }
  }
  return { records };
}

const STATUS_RANK: Readonly<Record<ConfigurationItemStatusV1, number>> = { action: 0, changed: 1, warning: 2, inactive: 3, ok: 4 };

/** Match the query against titles and aliases; title prefixes rank first, then items needing the user. */
export function searchConfiguration(
  index: ConfigurationSearchIndexV1,
  query: string,
  limitPerScope = 20,
): ConfigurationSearchResultV1 {
  const needle = normalizeConfigurationSearchText(query.trim());
  const scopes = ['item', 'group', 'entry'] as const;
  const matched: Record<ConfigurationSearchScopeV1, { hit: ConfigurationSearchHitV1; rank: number; status: number }[]> = {
    item: [],
    group: [],
    entry: [],
  };
  if (needle.length > 0) {
    for (const record of index.records) {
      const at = record.normalizedTitle.indexOf(needle);
      const aliasMatch = at < 0 && record.normalizedAlias.includes(needle);
      if (at < 0 && !aliasMatch) continue;
      matched[record.scope].push({
        hit: {
          scope: record.scope,
          targetId: record.targetId,
          entryId: record.entryId,
          kind: record.kind,
          title: record.title,
          // Normalization keeps most titles' length; drop the highlight where it does not.
          match: at >= 0 && record.normalizedTitle.length === record.title.length
            ? { start: at, end: at + needle.length }
            : null,
        },
        rank: at === 0 ? 0 : at > 0 ? 1 : 2,
        status: record.status === null ? 5 : STATUS_RANK[record.status],
      });
    }
  }
  const hits = {} as Record<ConfigurationSearchScopeV1, readonly ConfigurationSearchHitV1[]>;
  const totals = {} as Record<ConfigurationSearchScopeV1, number>;
  for (const scope of scopes) {
    const sorted = matched[scope].sort((left, right) => (
      left.rank - right.rank
      || left.status - right.status
      || compareUtf16CodeUnits(left.hit.title, right.hit.title)
      || compareUtf16CodeUnits(left.hit.targetId, right.hit.targetId)
    ));
    totals[scope] = sorted.length;
    hits[scope] = sorted.slice(0, limitPerScope).map(({ hit }) => hit);
  }
  return { query, hits, totals };
}
