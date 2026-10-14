import {
  MarkerType,
  Position,
  type Edge,
  type Node,
  type NodeHandle,
} from '@xyflow/react';
import type { ElkExtendedEdge, ElkNode } from 'elkjs';
import ELK from 'elkjs/lib/elk-api.js';

import { createDependencyGraphLayoutWorker } from '#workshop/provider/graph-layout-worker';

import type {
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

/** Compact node geometry in canvas coordinates, independent of mobile layout sizing. */
export const dependencyGraphNodeSize = Object.freeze({
  width: 188,
  height: 48,
} as const);

const dependencyGraphNodeHandles = Object.freeze([
  Object.freeze({
    type: 'target',
    position: Position.Left,
    x: 0,
    y: dependencyGraphNodeSize.height / 2,
    width: 0,
    height: 0,
  }),
  Object.freeze({
    type: 'source',
    position: Position.Right,
    x: dependencyGraphNodeSize.width,
    y: dependencyGraphNodeSize.height / 2,
    width: 0,
    height: 0,
  }),
] satisfies readonly NodeHandle[]);

export type DependencyGraphPoint = Readonly<{
  x: number;
  y: number;
}>;

export type DependencyGraphNodeData = Record<string, unknown> & Readonly<{
  viewModel: LocalPreviewGraphNodeViewModelV1;
  highlighted: boolean;
  unresolvedCount: number;
  dimmed: boolean;
  conflictAction: Readonly<{
    disabled: boolean;
    label: string;
    pending: boolean;
    run(): void;
  }> | null;
}>;

export type DependencyGraphEdgeData = Record<string, unknown> & Readonly<{
  viewModel: LocalPreviewGraphEdgeViewModelV1;
  highlighted: boolean;
  dimmed: boolean;
  /** ELK orthogonal route points, including endpoints, in canvas coordinates. */
  points: readonly DependencyGraphPoint[];
  sourceTitle: string;
  targetTitle: string;
}>;

export type DependencyGraphFlowNode = Node<DependencyGraphNodeData, 'dependency-graph'> & {
  data: DependencyGraphNodeData;
};
export type DependencyGraphFlowEdge = Edge<DependencyGraphEdgeData, 'dependency-graph'> & {
  data: DependencyGraphEdgeData;
};

export type DependencyGraphLayout = Readonly<{
  nodes: readonly DependencyGraphFlowNode[];
  edges: readonly DependencyGraphFlowEdge[];
}>;

const elkLayoutOptions = Object.freeze({
  'elk.algorithm': 'layered',
  'elk.direction': 'RIGHT',
  'elk.edgeRouting': 'ORTHOGONAL',
  'elk.layered.cycleBreaking.strategy': 'GREEDY',
  'elk.layered.crossingMinimization.strategy': 'LAYER_SWEEP',
  'elk.layered.nodePlacement.strategy': 'NETWORK_SIMPLEX',
  // Sort input IDs to make same-layer placement deterministic.
  'elk.layered.considerModelOrder.strategy': 'NODES_AND_EDGES',
  'elk.spacing.nodeNode': '14',
  'elk.layered.spacing.nodeNodeBetweenLayers': '48',
  'elk.layered.spacing.edgeNodeBetweenLayers': '10',
  'elk.layered.spacing.edgeEdgeBetweenLayers': '8',
  'elk.spacing.edgeNode': '10',
  'elk.spacing.edgeEdge': '8',
  'elk.spacing.componentComponent': '28',
  'elk.padding': '[top=12,left=12,bottom=12,right=12]',
} as const);

type ElkInstance = InstanceType<typeof ELK>;

let sharedElk: Promise<ElkInstance> | null = null;
let currentGeometry: Readonly<{ key: string; result: Promise<ElkNode> }> | null = null;

function elkInstance(): Promise<ElkInstance> {
  // Node/SSR geometry checks have no browser Worker. The browser only loads
  // the small ELK API here; the layout engine runs in its emitted Worker.
  sharedElk ??= typeof Worker === 'undefined'
    ? import('elkjs/lib/elk.bundled.js').then(({ default: BundledElk }) => new BundledElk())
    : Promise.resolve(new ELK({ workerFactory: createDependencyGraphLayoutWorker }));
  return sharedElk;
}

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function roundedCoordinate(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function sectionPoints(edge: ElkExtendedEdge): readonly DependencyGraphPoint[] | null {
  const section = edge.sections?.[0];
  if (!section) return null;
  return Object.freeze([
    section.startPoint,
    ...(section.bendPoints ?? []),
    section.endPoint,
  ].map(({ x, y }) => Object.freeze({
    x: roundedCoordinate(x),
    y: roundedCoordinate(y),
  })));
}

/** Fall back to a straight source-right to target-left edge when no route exists. */
function fallbackPoints(
  positions: ReadonlyMap<string, DependencyGraphPoint>,
  sourceNodeId: string,
  targetNodeId: string,
): readonly DependencyGraphPoint[] {
  const source = positions.get(sourceNodeId);
  const target = positions.get(targetNodeId);
  if (!source || !target) return Object.freeze([]);
  return Object.freeze([
    Object.freeze({
      x: source.x + dependencyGraphNodeSize.width,
      y: source.y + dependencyGraphNodeSize.height / 2,
    }),
    Object.freeze({
      x: target.x,
      y: target.y + dependencyGraphNodeSize.height / 2,
    }),
  ]);
}

/**
 * Run deterministic ELK layered layout over real nodes and edges sorted by ID. Orthogonal routing aligns high-
 * fan-in dependencies; unresolved relations do not create synthetic nodes. Diagnostic highlighting is mapped
 * afterward so overlay changes do not trigger layout.
 */
export async function layoutDependencyGraph(
  graph: LocalPreviewGraphViewModelV1,
): Promise<DependencyGraphLayout> {
  const sortedNodes = [...graph.nodes].sort((left, right) => (
    compareText(left.nodeId, right.nodeId)
  ));
  const sortedEdges = [...graph.edges].sort((left, right) => (
    compareText(left.edgeId, right.edgeId)
  ));
  const unresolvedCountByNodeId = new Map<string, number>();
  for (const relation of graph.unresolvedRelations) {
    unresolvedCountByNodeId.set(
      relation.declaredByNodeId,
      (unresolvedCountByNodeId.get(relation.declaredByNodeId) ?? 0) + 1,
    );
  }
  const titleByNodeId = new Map(sortedNodes.map((node) => [node.nodeId, node.title]));

  if (sortedNodes.length === 0) {
    return Object.freeze({ nodes: Object.freeze([]), edges: Object.freeze([]) });
  }

  const geometryInput = {
    id: 'dependency-graph',
    layoutOptions: { ...elkLayoutOptions },
    children: sortedNodes.map((node) => ({
      id: node.nodeId,
      width: dependencyGraphNodeSize.width,
      height: dependencyGraphNodeSize.height,
    })),
    edges: sortedEdges.map((edge) => ({
      id: edge.edgeId,
      sources: [edge.sourceNodeId],
      targets: [edge.targetNodeId],
    })),
  } satisfies ElkNode;
  // Status, titles, verdicts and progress do not affect geometry. Reuse only
  // the current topology, including its in-flight work, then project the
  // caller's latest metadata below. No session data or history is cached.
  const geometryKey = JSON.stringify([
    sortedNodes.map(({ nodeId }) => nodeId),
    sortedEdges.map(({ edgeId, sourceNodeId, targetNodeId }) => [edgeId, sourceNodeId, targetNodeId]),
  ]);
  if (currentGeometry?.key !== geometryKey) {
    const pending = elkInstance().then((elk) => elk.layout(geometryInput));
    currentGeometry = { key: geometryKey, result: pending };
    void pending.catch(() => {
      if (currentGeometry?.result === pending) currentGeometry = null;
    });
  }
  const result = await currentGeometry.result;

  const positions = new Map<string, DependencyGraphPoint>();
  for (const child of result.children ?? []) {
    positions.set(child.id, Object.freeze({
      x: roundedCoordinate(child.x ?? 0),
      y: roundedCoordinate(child.y ?? 0),
    }));
  }
  const routedPoints = new Map<string, readonly DependencyGraphPoint[]>();
  for (const edge of result.edges ?? []) {
    const points = sectionPoints(edge)
      ?? fallbackPoints(positions, edge.sources[0] ?? '', edge.targets[0] ?? '');
    routedPoints.set(edge.id, points);
  }

  const nodes = sortedNodes.map((viewModel): DependencyGraphFlowNode => ({
    id: viewModel.nodeId,
    type: 'dependency-graph',
    position: positions.get(viewModel.nodeId) ?? { x: 0, y: 0 },
    width: dependencyGraphNodeSize.width,
    height: dependencyGraphNodeSize.height,
    measured: { ...dependencyGraphNodeSize },
    handles: dependencyGraphNodeHandles.map((handle) => ({ ...handle })),
    skipMeasurement: true,
    sourcePosition: Position.Right,
    targetPosition: Position.Left,
    draggable: false,
    connectable: false,
    selectable: true,
    deletable: false,
    focusable: true,
    ariaRole: 'group',
    ariaLabel: viewModel.accessibleText,
    data: {
      viewModel,
      highlighted: false,
      unresolvedCount: unresolvedCountByNodeId.get(viewModel.nodeId) ?? 0,
      dimmed: false,
      conflictAction: null,
    },
  }));
  const edges = sortedEdges.map((viewModel): DependencyGraphFlowEdge => ({
    id: viewModel.edgeId,
    type: 'dependency-graph',
    source: viewModel.sourceNodeId,
    target: viewModel.targetNodeId,
    markerEnd: viewModel.kind === 'dependency'
      ? { type: MarkerType.ArrowClosed }
      : undefined,
    reconnectable: false,
    selectable: true,
    deletable: false,
    focusable: true,
    ariaRole: 'group',
    ariaLabel: viewModel.accessibleText,
    interactionWidth: 16,
    data: {
      viewModel,
      highlighted: false,
      dimmed: false,
      points: routedPoints.get(viewModel.edgeId) ?? [],
      sourceTitle: titleByNodeId.get(viewModel.sourceNodeId) ?? viewModel.sourceNodeId,
      targetTitle: titleByNodeId.get(viewModel.targetNodeId) ?? viewModel.targetNodeId,
    },
  }));

  return Object.freeze({
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });
}
