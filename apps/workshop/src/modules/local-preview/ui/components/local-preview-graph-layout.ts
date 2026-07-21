import dagre from '@dagrejs/dagre';
import {
  MarkerType,
  Position,
  type Edge,
  type Node,
} from '@xyflow/react';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

export const localPreviewGraphLayoutSettingsV1 = Object.freeze({
  rankdir: 'LR',
  ranker: 'network-simplex',
  acyclicer: 'greedy',
  nodesep: 48,
  edgesep: 24,
  ranksep: 96,
  marginx: 24,
  marginy: 24,
} as const);

export const localPreviewGraphNodeSizeV1 = Object.freeze({
  width: 272,
  height: 128,
} as const);

export type LocalPreviewFlowNodeDataV1 = Record<string, unknown> & Readonly<{
  viewModel: LocalPreviewGraphNodeViewModelV1;
  highlighted: boolean;
}>;

export type LocalPreviewFlowEdgeDataV1 = Record<string, unknown> & Readonly<{
  viewModel: LocalPreviewGraphEdgeViewModelV1;
  highlighted: boolean;
}>;

export type LocalPreviewFlowNodeV1 = Node<
  LocalPreviewFlowNodeDataV1,
  'local-preview'
>;

export type LocalPreviewFlowEdgeV1 = Edge<
  LocalPreviewFlowEdgeDataV1,
  'local-preview'
>;

export type LocalPreviewFlowLayoutV1 = Readonly<{
  nodes: readonly LocalPreviewFlowNodeV1[];
  edges: readonly LocalPreviewFlowEdgeV1[];
}>;

function compareText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

function roundedCoordinate(value: number): number {
  return Math.round(value * 1_000) / 1_000;
}

function highlightedReferences(
  graph: LocalPreviewGraphViewModelV1,
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
): Readonly<{
  nodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
}> {
  const references = overlay.state === 'conflict'
    && overlay.minimumConflict?.explicit === true
    ? overlay.minimumConflict
    : {
        nodeIds: overlay.highlightedNodeIds,
        edgeIds: overlay.highlightedEdgeIds,
        unresolvedRelationIds: overlay.highlightedUnresolvedRelationIds,
      };
  const unresolvedRelationIds = new Set(references.unresolvedRelationIds);
  const unresolvedSourceNodeIds = graph.unresolvedRelations
    .filter(({ relationId }) => unresolvedRelationIds.has(relationId))
    .map(({ declaredByNodeId }) => declaredByNodeId);
  return {
    nodeIds: new Set([...references.nodeIds, ...unresolvedSourceNodeIds]),
    edgeIds: new Set(references.edgeIds),
  };
}

/**
 * Runs one deterministic Dagre pass over real nodes and real edges only.
 * Unresolved relations intentionally never become synthetic closure nodes.
 */
export function layoutLocalPreviewGraphV1(
  graph: LocalPreviewGraphViewModelV1,
  overlay: LocalPreviewDiagnosticOverlayViewModelV1,
): LocalPreviewFlowLayoutV1 {
  const sortedNodes = [...graph.nodes].sort((left, right) => (
    compareText(left.nodeId, right.nodeId)
  ));
  const sortedEdges = [...graph.edges].sort((left, right) => (
    compareText(left.edgeId, right.edgeId)
  ));
  const layoutGraph = new dagre.graphlib.Graph({
    directed: true,
    multigraph: true,
  });
  layoutGraph.setGraph({ ...localPreviewGraphLayoutSettingsV1 });
  layoutGraph.setDefaultEdgeLabel(() => ({}));

  for (const node of sortedNodes) {
    layoutGraph.setNode(node.nodeId, { ...localPreviewGraphNodeSizeV1 });
  }
  for (const edge of sortedEdges) {
    layoutGraph.setEdge(
      edge.sourceNodeId,
      edge.targetNodeId,
      { minlen: 1, weight: edge.kind === 'dependency' ? 2 : 1 },
      edge.edgeId,
    );
  }
  dagre.layout(layoutGraph);

  const highlighted = highlightedReferences(graph, overlay);
  const nodes = sortedNodes.map((viewModel): LocalPreviewFlowNodeV1 => {
    const position = layoutGraph.node(viewModel.nodeId) as dagre.Node;
    return {
      id: viewModel.nodeId,
      type: 'local-preview',
      position: {
        x: roundedCoordinate(position.x - localPreviewGraphNodeSizeV1.width / 2),
        y: roundedCoordinate(position.y - localPreviewGraphNodeSizeV1.height / 2),
      },
      width: localPreviewGraphNodeSizeV1.width,
      height: localPreviewGraphNodeSizeV1.height,
      initialWidth: localPreviewGraphNodeSizeV1.width,
      initialHeight: localPreviewGraphNodeSizeV1.height,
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
        highlighted: highlighted.nodeIds.has(viewModel.nodeId),
      },
    };
  });
  const edges = sortedEdges.map((viewModel): LocalPreviewFlowEdgeV1 => ({
    id: viewModel.edgeId,
    type: 'local-preview',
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
    interactionWidth: 24,
    data: {
      viewModel,
      highlighted: highlighted.edgeIds.has(viewModel.edgeId),
    },
  }));

  return Object.freeze({
    nodes: Object.freeze(nodes),
    edges: Object.freeze(edges),
  });
}
