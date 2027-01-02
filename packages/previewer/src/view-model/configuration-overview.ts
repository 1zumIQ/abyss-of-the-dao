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
import type { LocalPreviewInteractionEntryV1 } from './interaction';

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
  builtinNodeIds?: Pick<ReadonlySet<string>, 'has' | 'size' | 'keys'>;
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

export const configurationTypeOrder: Readonly<Record<ConfigurationItemTypeV1 | 'group', number>> = { core: 0, dlc: 1, mod: 2, group: 3 };
export const configurationStatusOrder: Readonly<Record<ConfigurationItemStatusV1, number>> = {
  action: 0, changed: 1, warning: 2, inactive: 3, ok: 4,
};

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

function missingByDeclarer(graph: ConfigurationGraphInput): ReadonlyMap<string, readonly ConfigurationMissingRequirementV1[]> {
  const byNode = new Map<string, ConfigurationMissingRequirementV1[]>();
  for (const relation of graph.unresolvedRelations) {
    if (!isConfigurationMissingRequirement(relation)) continue;
    const list = byNode.get(relation.declaredByNodeId) ?? [];
    list.push(relation);
    byNode.set(relation.declaredByNodeId, list);
  }
  return byNode;
}

function statusOf(
  node: LocalPreviewGraphNodeViewModelV1,
  missing: ReturnType<typeof missingByDeclarer>,
): ConfigurationItemStatusV1 {
  if (configurationItemBlocked(node) || missing.has(node.nodeId)) return 'action';
  if (configurationItemChanged(node)) return 'changed';
  if (configurationItemInactive(node)) return 'inactive';
  if (itemWarning(node)) return 'warning';
  return 'ok';
}

/** Status of every graph item, by node id. */
function configurationItemStatuses(
  graph: ConfigurationGraphInput,
  missing = missingByDeclarer(graph),
): ReadonlyMap<string, ConfigurationItemStatusV1> {
  const statuses = new Map<string, ConfigurationItemStatusV1>();
  for (const node of graph.nodes) statuses.set(node.nodeId, statusOf(node, missing));
  return statuses;
}

export type ConfigurationChecksSummaryV1 = Readonly<{
  /** The blocking findings. */
  blocked: readonly LocalPreviewDiagnosticOverlayViewModelV1['items'][number][];
  /** The items needing action that no blocking finding names, in graph order. */
  unnamed: readonly LocalPreviewGraphNodeViewModelV1[];
  /** The findings that don't block saving. */
  notices: readonly LocalPreviewDiagnosticOverlayViewModelV1['items'][number][];
  /** What to resolve before saving: the blocking findings and the unnamed items. */
  toResolve: number;
  /** What the Checks tab counts: every card it lists. */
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
  const notices = overlay.items.filter(({ severity }) => severity !== 'blocked');
  const named = new Set(blocked.flatMap(({ nodeIds }) => nodeIds));
  const action = graph.nodes.filter(({ nodeId }) => statuses.get(nodeId) === 'action');
  const unnamed = action.filter(({ nodeId }) => !named.has(nodeId));
  const toResolve = blocked.length + unnamed.length;
  return {
    blocked,
    unnamed,
    notices,
    toResolve,
    badgeCount: toResolve + notices.length,
    needNothing: graph.nodes.length - action.length,
    total: graph.nodes.length,
    folded: graph.nodes.length > DEFAULT_MINIMUM_FOLDED_NODES,
  };
}

export type ConfigurationGraphIndexV1 = Readonly<{
  graph: ConfigurationGraphInput;
  nodesById: ReadonlyMap<string, LocalPreviewGraphNodeViewModelV1>;
  sortedNodes: ConfigurationGraphInput['nodes'];
  missingByNodeId: ReturnType<typeof missingByDeclarer>;
  statuses: ReturnType<typeof configurationItemStatuses>;
  requirementsOf: ReadonlyMap<string, readonly string[]>;
  dependentsOf: ReadonlyMap<string, readonly string[]>;
  conflictsOf: ReadonlyMap<string, readonly string[]>;
  /** The declared range between two items, by `configurationRangeKey`; a conflict's reads either way. */
  ranges: ReadonlyMap<string, string>;
}>;

export function configurationRangeKey(sourceId: string, targetId: string): string {
  return `${sourceId}\u0000${targetId}`;
}

/** Status, ordering and relations shared by the overview, focus traversal, inspector, rail and search. */
export function configurationGraphIndex(graph: ConfigurationGraphInput): ConfigurationGraphIndexV1 {
  const sortedNodes = [...graph.nodes].sort((left, right) => compareUtf16CodeUnits(left.nodeId, right.nodeId));
  const nodesById = new Map<string, LocalPreviewGraphNodeViewModelV1>();
  for (const node of graph.nodes) nodesById.set(node.nodeId, node);
  const missingByNodeId = missingByDeclarer(graph);
  const statuses = configurationItemStatuses(graph, missingByNodeId);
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
  return { graph, nodesById, sortedNodes, missingByNodeId, statuses, requirementsOf, dependentsOf, conflictsOf, ranges };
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
  index: ConfigurationGraphIndexV1,
  options: ConfigurationOverviewOptionsV1 = {},
): ConfigurationOverviewV1 {
  const { graph, statuses, sortedNodes, missingByNodeId } = index;
  const minimumFoldedNodes = options.minimumFoldedNodes ?? DEFAULT_MINIMUM_FOLDED_NODES;
  const hubMinimumDependents = options.hubMinimumDependents ?? DEFAULT_HUB_MINIMUM_DEPENDENTS;
  const pinned = new Set(options.pinnedNodeIds ?? []);
  const { builtinNodeIds } = options;
  const core = builtinNodeIds?.size ? graph.nodes.find(node => node.kind === 'core') : undefined;
  const folded = sortedNodes.length > minimumFoldedNodes;

  const reasons = new Map<string, ConfigurationOverviewItemReasonV1>();
  if (!folded) {
    for (const node of sortedNodes) reasons.set(node.nodeId, 'all');
  } else {
    for (const node of sortedNodes) {
      const status = statuses.get(node.nodeId);
      // Built-ins participate in dependency calculations but never join an external DLC stack.
      if (pinned.has(node.nodeId) || (core && builtinNodeIds?.has(node.nodeId))) reasons.set(node.nodeId, 'pinned');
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
  // Only the drawing uses the core as the endpoint. Group anchors and missing requirements keep the package ID.
  const endpoint = (id: string) => core && builtinNodeIds?.has(id) ? core.nodeId : id;
  const nodes: ConfigurationOverviewNodeV1[] = [];
  const representativeByNodeId = new Map<string, string>();
  let actionCount = 0;
  for (const node of sortedNodes) {
    const status = statuses.get(node.nodeId)!;
    if (status === 'action') actionCount += 1;
    const reason = reasons.get(node.nodeId);
    if (reason === undefined) continue;
    const representative = endpoint(node.nodeId);
    representativeByNodeId.set(node.nodeId, representative);
    if (representative !== node.nodeId) continue;
    nodes.push({
      kind: 'item',
      id: node.nodeId,
      node,
      type: configurationItemType(node),
      status,
      reason,
      dependentCount: dependentCount(node.nodeId),
      missing: missingByNodeId.get(node.nodeId) ?? [],
    });
  }
  const groups = [...groupDrafts.entries()]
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
      configurationTypeOrder[left.type] - configurationTypeOrder[right.type]
      || right.memberNodeIds.length - left.memberNodeIds.length
      || compareUtf16CodeUnits(left.id, right.id)
    ));
  nodes.push(...groups);

  const edges: ConfigurationOverviewEdgeV1[] = [];
  const conflicts: ConfigurationOverviewEdgeV1[] = [];
  const sortedEdges = [...graph.edges].sort((left, right) => compareUtf16CodeUnits(left.edgeId, right.edgeId));
  for (const edge of sortedEdges) {
    if (!reasons.has(edge.sourceNodeId) || !reasons.has(edge.targetNodeId)) continue;
    const sourceId = endpoint(edge.sourceNodeId);
    const targetId = endpoint(edge.targetNodeId);
    if (core && sourceId === targetId) continue;
    // A conflict with a child can share the path of a dependency on the core. Paint it last.
    const layer = core && edge.kind === 'conflict' ? conflicts : edges;
    layer.push({
      id: edge.edgeId,
      kind: edge.kind,
      sourceId,
      targetId,
      change: edge.change,
      attention: edge.attention,
      range: edgeRange(edge),
      memberCount: 1,
    });
  }
  const addBundle = (sourceId: string, anchor: string, memberCount: number) => {
    edges.push({
      id: `bundle:${sourceId}->${anchor}`,
      kind: 'bundle',
      sourceId,
      targetId: endpoint(anchor),
      change: 'preserved',
      attention: 'none',
      range: null,
      memberCount,
    });
  };
  // A single item whose requirements are folded reaches its drawn anchors through them.
  for (const node of nodes) {
    if (node.kind !== 'item' || node.reason !== 'single') continue;
    const direct = new Set(index.requirementsOf.get(node.id) ?? []);
    for (const anchor of anchorsOf(node.id, new Set())) {
      if (!direct.has(anchor)) addBundle(node.id, anchor, 1);
    }
  }
  for (const group of groups) {
    for (const anchor of group.anchorNodeIds) addBundle(group.id, anchor, group.memberNodeIds.length);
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
      sourceId: endpoint(relation.declaredByNodeId),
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

  for (const conflict of conflicts) edges.push(conflict);
  return {
    nodes,
    edges,
    representativeByNodeId,
    itemCount: sortedNodes.length,
    actionCount,
    folded,
  };
}

/**
 * The items within reach of one item: what it builds on and what builds on it, each followed up to `depth` steps in
 * its own direction, plus what it conflicts with. The result keeps only relations among those items.
 */
export function configurationNeighbourhood(
  index: ConfigurationGraphIndexV1,
  nodeId: string,
  depth: ConfigurationFocusDepthV1,
  builtinNodeIds?: ConfigurationOverviewOptionsV1['builtinNodeIds'],
): ConfigurationGraphInput {
  const { graph } = index;
  if (!index.nodesById.has(nodeId)) return { nodes: [], edges: [], unresolvedRelations: [] };
  const limit = depth === 'all' ? Number.POSITIVE_INFINITY : depth;
  // The expanded core and the built-ins it contains share one depth. Absent offers have no graph node.
  const roots = [nodeId];
  if (builtinNodeIds && index.nodesById.get(nodeId)?.kind === 'core') {
    for (const id of builtinNodeIds.keys()) if (index.nodesById.has(id)) roots.push(id);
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
  if (included.size === graph.nodes.length) return graph;
  return {
    nodes: graph.nodes.filter(({ nodeId: id }) => included.has(id)),
    edges: graph.edges.filter(({ sourceNodeId, targetNodeId }) => included.has(sourceNodeId) && included.has(targetNodeId)),
    unresolvedRelations: graph.unresolvedRelations.filter(({ declaredByNodeId }) => included.has(declaredByNodeId)),
  };
}

/** One item's neighbourhood, folded with the item pinned, so its many dependents still read as groups. */
export function focusConfigurationGraph(
  index: ConfigurationGraphIndexV1,
  nodeId: string,
  depth: ConfigurationFocusDepthV1,
  options: Omit<ConfigurationOverviewOptionsV1, 'pinnedNodeIds'> = {},
): ConfigurationOverviewV1 {
  const neighbourhood = configurationNeighbourhood(index, nodeId, depth, options.builtinNodeIds);
  // A smaller neighbourhood has its own adjacency and counts. A full one can reuse the entire index.
  return foldConfigurationGraph(neighbourhood === index.graph ? index : configurationGraphIndex(neighbourhood), {
    ...options, pinnedNodeIds: [nodeId],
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
  index: ConfigurationGraphIndexV1,
  overview: Pick<ConfigurationOverviewV1, 'nodes'>,
  availableDlcs: readonly string[] = [],
): ConfigurationCategoriesV1 {
  const { statuses, sortedNodes: nodes } = index;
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

export type ConfigurationEntryTitleV1 = Pick<LocalPreviewInteractionEntryV1, 'entryId' | 'kind'> & Readonly<{ title: string }>;

/** The title an entry ID carries after its `.<kind>.` segment, or the whole ID. */
export function configurationEntryTitleFromId(entryId: string, kind: string): string {
  const separator = `.${kind}.`;
  const at = entryId.indexOf(separator);
  if (at < 0) return entryId;
  const title = entryId.slice(at + separator.length);
  return title.length > 0 ? title : entryId;
}

export type ConfigurationSearchScopeV1 = 'item' | 'group' | 'entry';

type ConfigurationSearchRecord = ReturnType<typeof configurationSearchKeys> & Readonly<{
  scope: ConfigurationSearchScopeV1;
  /** Item node ID, group ID, or the entry's item node ID. */
  targetId: string;
  entryId: string | null;
  kind: string | null;
  statusRank: number;
}>;

export type ConfigurationSearchIndexV1 = Readonly<{
  records: readonly ConfigurationSearchRecord[];
}>;

export type ConfigurationSearchHitV1 = Pick<ConfigurationSearchRecord, 'scope' | 'targetId' | 'entryId' | 'kind' | 'title'> & Readonly<{
  /** Display offsets for a title match, absent for ID hits or length-changing normalization. */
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

/** Normalize once per title and ID, independently of the current query. */
export function configurationSearchKeys(title: string, alias = '') {
  return { title, normalizedTitle: normalizeConfigurationSearchText(title), normalizedAlias: normalizeConfigurationSearchText(alias) } as const;
}

/** Prefer the title. Only the bundle list displays a matching ID and needs its highlight. */
export function matchConfigurationText(
  { title, normalizedTitle, normalizedAlias }: ReturnType<typeof configurationSearchKeys>,
  needle: string,
  visibleAlias?: string,
) {
  const at = normalizedTitle.indexOf(needle);
  const byAlias = at < 0;
  const start = byAlias ? normalizedAlias.indexOf(needle) : at;
  if (start < 0) return null;
  // Never apply normalized offsets to a display string whose length changed.
  const aligned = byAlias ? normalizedAlias.length === visibleAlias?.length : normalizedTitle.length === title.length;
  return { byAlias, rank: byAlias ? 2 : start === 0 ? 0 : 1, match: aligned ? { start, end: start + needle.length } : null };
}

/**
 * A light search index over items, overview groups and the entry titles known so far. Titles come from the UI,
 * which owns the wording for unnamed items and groups.
 */
export function createConfigurationSearchIndex(input: Readonly<{
  graph: ConfigurationGraphIndexV1;
  overview: Pick<ConfigurationOverviewV1, 'nodes'>;
  diff: Pick<LocalPreviewUnifiedDiffViewModelV1, 'groups'>;
  availableDlcs: readonly string[];
  itemTitle(nodeId: string): string;
  groupTitle(group: ConfigurationOverviewGroupNodeV1): string;
  entries: ReadonlyMap<string, readonly ConfigurationEntryTitleV1[]>;
}>): ConfigurationSearchIndexV1 {
  const { graph, statuses } = input.graph;
  const records: ConfigurationSearchRecord[] = [];
  function indexItem(targetId: string, kind: ConfigurationItemTypeV1, alias: string) {
    records.push({
      scope: 'item', targetId, entryId: null, kind,
      ...configurationSearchKeys(input.itemTitle(targetId), alias),
      statusRank: configurationStatusOrder[statuses.get(targetId) ?? 'inactive'],
    });
  }
  for (const node of graph.nodes) {
    indexItem(node.nodeId, configurationItemType(node), node.ownerId);
  }
  for (const id of input.availableDlcs) indexItem(id, 'dlc', id);
  for (const node of input.overview.nodes) {
    if (node.kind !== 'group') continue;
    records.push({
      scope: 'group',
      targetId: node.id,
      entryId: null,
      kind: node.type,
      ...configurationSearchKeys(input.groupTitle(node)),
      statusRank: 0,
    });
  }
  function indexEntry(targetId: string, entryId: string, kind: string, title: string) {
    records.push({
      scope: 'entry', targetId, entryId, kind,
      ...configurationSearchKeys(title, entryId),
      statusRank: 0,
    });
  }
  // Each projection has unique entries per node. Loaded titles replace the diff's ID-derived names.
  for (const group of input.diff.groups) {
    for (const { nodeId, entryGroups } of group.items) {
      if (input.entries.has(nodeId) || !statuses.has(nodeId)) continue;
      for (const { items } of entryGroups) {
        for (const { entryId, kind } of items) indexEntry(nodeId, entryId, kind, configurationEntryTitleFromId(entryId, kind));
      }
    }
  }
  for (const [nodeId, entries] of input.entries) {
    if (!statuses.has(nodeId)) continue;
    for (const { entryId, kind, title } of entries) indexEntry(nodeId, entryId, kind, title);
  }
  return { records };
}

/** Match the query against titles and aliases; title prefixes rank first, then items needing the user. */
export function searchConfiguration(
  index: ConfigurationSearchIndexV1,
  query: string,
  limitPerScope = 20,
): ConfigurationSearchResultV1 {
  const needle = normalizeConfigurationSearchText(query.trim());
  const matched: Record<ConfigurationSearchScopeV1, {
    record: ConfigurationSearchRecord;
    result: NonNullable<ReturnType<typeof matchConfigurationText>>;
  }[]> = {
    item: [],
    group: [],
    entry: [],
  };
  if (needle.length > 0) {
    for (const record of index.records) {
      const result = matchConfigurationText(record, needle);
      if (result) matched[record.scope].push({ record, result });
    }
  }
  function hitsFor(scope: ConfigurationSearchScopeV1): ConfigurationSearchHitV1[] {
    return matched[scope].sort((left, right) => (
      left.result.rank - right.result.rank
      || left.record.statusRank - right.record.statusRank
      || compareUtf16CodeUnits(left.record.title, right.record.title)
      || compareUtf16CodeUnits(left.record.targetId, right.record.targetId)
    )).slice(0, limitPerScope).map(({ record: { scope, targetId, entryId, kind, title }, result }) => ({
      scope, targetId, entryId, kind, title, match: result.match,
    }));
  }
  return {
    query,
    hits: { item: hitsFor('item'), group: hitsFor('group'), entry: hitsFor('entry') },
    totals: { item: matched.item.length, group: matched.group.length, entry: matched.entry.length },
  };
}
