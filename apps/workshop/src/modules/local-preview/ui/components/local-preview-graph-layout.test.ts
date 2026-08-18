import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

import { layoutLocalPreviewGraphV1 } from './local-preview-graph-layout';

function node(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV1 {
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    title: nodeId,
    required: kind === 'component',
    membership: { actual: true, proposed: true },
    versions: { actual: '1.0.0', proposed: '1.0.0' },
    enabled: { actual: true, proposed: true },
    activity: { actual: 'active', proposed: 'active' },
    availability: {
      actual: kind === 'package' ? 'available' : null,
      proposed: kind === 'package' ? 'available' : null,
    },
    change: 'preserved',
    applicationEffect: 'none',
    changedEntryCount: 0,
    hardPinned: false,
    hardExcluded: false,
    provenance: kind === 'package' ? 'actual' : null,
    attention: 'none',
    blocked: false,
    diagnosticCodes: [],
    statusTokens: ['actual', 'proposed'],
    statusLabels: ['已安装'],
    accessibleText: `${nodeId}，已安装`,
  };
}

function edge(
  edgeId: string,
  sourceNodeId: string,
  targetNodeId: string,
): LocalPreviewGraphEdgeViewModelV1 {
  return {
    edgeId,
    kind: 'dependency',
    sourceNodeId,
    targetNodeId,
    declarations: {
      actual: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
      proposed: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
    },
    change: 'preserved',
    activity: { actual: 'active', proposed: 'active' },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['依赖关系'],
    accessibleText: `${sourceNodeId} 依赖 ${targetNodeId}`,
  };
}

function fixture(): Readonly<{
  graph: LocalPreviewGraphViewModelV1;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
}> {
  const nodes = [
    node('package:dlc:daoyuan.feature', 'package'),
    node('component:daoyuan.core', 'component'),
    node('package:dlc:daoyuan.unrelated', 'package'),
  ];
  const edges = [edge(
    'dependency:package:dlc:daoyuan.feature->component:daoyuan.core',
    nodes[0]!.nodeId,
    nodes[1]!.nodeId,
  )];
  return {
    graph: {
      nodes,
      edges,
      unresolvedRelations: [{
        relationId: 'dependency:package:dlc:daoyuan.feature->package:dlc:missing',
        kind: 'dependency',
        declaredByNodeId: nodes[0]!.nodeId,
        targetOwnerId: 'dlc:missing',
        targetKind: 'package',
        targetNodeId: 'package:dlc:missing',
        ranges: { actual: null, proposed: '^1.0.0' },
        change: 'added',
        verification: 'verified',
        attention: 'blocked',
        accessibleText: '功能包的依赖关系指向未识别的依赖目标；需要处理',
      }],
      inactiveComponents: [],
      verdict: {
        status: 'verdict',
        verdict: 'invalid',
        reason: null,
        diagnosticCodes: ['DEPENDENCY_CONFLICT'],
      },
      summary: {
        nodeCount: nodes.length,
        edgeCount: edges.length,
        addedNodes: 0,
        removedNodes: 0,
        changedNodes: 0,
        conflictNodes: 2,
        blockedNodes: 2,
        unresolvedRelations: 1,
        accessibleText: '依赖图共 3 个节点、1 条关系',
      },
    },
    overlay: {
      state: 'conflict',
      title: '发现需要处理的冲突',
      description: '只高亮最小冲突关系。',
      ariaLive: 'polite',
      items: [],
      minimumConflict: {
        explicit: true,
        nodeIds: [nodes[0]!.nodeId, nodes[1]!.nodeId],
        edgeIds: [edges[0]!.edgeId],
        unresolvedRelationIds: [],
      },
      highlightedNodeIds: nodes.map(({ nodeId }) => nodeId),
      highlightedEdgeIds: edges.map(({ edgeId }) => edgeId),
      highlightedUnresolvedRelationIds: [],
      accessibleText: '发现需要处理的冲突。只高亮最小冲突关系。',
    },
  };
}

describe('layoutLocalPreviewGraphV1', () => {
  it('lays out sorted input deterministically with fixed Dagre settings', () => {
    const { graph, overlay } = fixture();
    const first = layoutLocalPreviewGraphV1(graph, overlay);
    const second = layoutLocalPreviewGraphV1({
      ...graph,
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    }, overlay);

    expect(first.nodes.map(({ id, position }) => ({ id, position }))).toEqual(
      second.nodes.map(({ id, position }) => ({ id, position })),
    );
    expect(first.nodes.map(({ id }) => id)).toEqual(
      [...graph.nodes].map(({ nodeId }) => nodeId).sort(),
    );
    expect(first.edges.map(({ id }) => id)).toEqual(
      [...graph.edges].map(({ edgeId }) => edgeId).sort(),
    );
  });

  it('creates one flow node per real package or component and no fake closure', () => {
    const { graph, overlay } = fixture();
    const layout = layoutLocalPreviewGraphV1(graph, overlay);

    expect(layout.nodes).toHaveLength(graph.nodes.length);
    expect(layout.nodes.map(({ id }) => id)).not.toContain('package:dlc:missing');
    expect(layout.edges).toHaveLength(graph.edges.length);
    expect(layout.nodes.every(({ draggable, connectable }) => (
      draggable === false && connectable === false
    ))).toBe(true);
    expect(layout.nodes.every(({ width, height, initialWidth, initialHeight }) => (
      width === 248
      && height === 84
      && initialWidth === 248
      && initialHeight === 84
    ))).toBe(true);
  });

  it('limits conflict highlighting to the explicit minimum conflict set', () => {
    const { graph, overlay } = fixture();
    const layout = layoutLocalPreviewGraphV1(graph, overlay);

    expect(layout.nodes.filter(({ data }) => data.highlighted).map(({ id }) => id)).toEqual(
      [...overlay.minimumConflict!.nodeIds].sort(),
    );
    expect(layout.edges.filter(({ data }) => data?.highlighted).map(({ id }) => id)).toEqual(
      overlay.minimumConflict!.edgeIds,
    );
  });

  it('does not present derived conflict references as an explicit minimum set', () => {
    const { graph, overlay } = fixture();
    const derivedOverlay: LocalPreviewDiagnosticOverlayViewModelV1 = {
      ...overlay,
      minimumConflict: {
        ...overlay.minimumConflict!,
        explicit: false,
        nodeIds: [graph.nodes[0]!.nodeId],
        edgeIds: [],
      },
    };
    const layout = layoutLocalPreviewGraphV1(graph, derivedOverlay);

    expect(layout.nodes.filter(({ data }) => data.highlighted).map(({ id }) => id)).toEqual(
      [...overlay.highlightedNodeIds].sort(),
    );
    expect(layout.edges.filter(({ data }) => data?.highlighted).map(({ id }) => id)).toEqual(
      overlay.highlightedEdgeIds,
    );
  });
});
