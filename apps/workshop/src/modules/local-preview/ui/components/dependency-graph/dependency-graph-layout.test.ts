import { describe, expect, it } from 'vitest';

import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphEdgeViewModelV2,
  LocalPreviewGraphNodeViewModelV2,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';

import {
  dependencyGraphNodeSize,
  layoutDependencyGraph,
} from './dependency-graph-layout';

function node(
  nodeId: string,
  kind: 'component' | 'package',
): LocalPreviewGraphNodeViewModelV2 {
  return {
    nodeId,
    kind,
    ownerId: nodeId.split(':').slice(1).join(':'),
    packageType: kind === 'package' ? 'dlc' : null,
    title: nodeId,
    required: kind === 'component',
    membership: { actual: true, proposed: true },
    versions: { actual: '1.0.0', proposed: '1.0.0' },
    runtimeStatus: { actual: 'enabled', proposed: 'enabled' },
    availability: {
      actual: kind === 'package' ? 'available' : null,
      proposed: kind === 'package' ? 'available' : null,
    },
    change: 'preserved',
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
  kind: 'dependency' | 'conflict' = 'dependency',
): LocalPreviewGraphEdgeViewModelV2 {
  return {
    edgeId,
    kind,
    sourceNodeId,
    targetNodeId,
    declarations: {
      actual: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
      proposed: [{ declaredByNodeId: sourceNodeId, targetNodeId, range: '^1.0.0' }],
    },
    change: 'preserved',
    presence: { actual: 'installed', proposed: 'installed' },
    satisfaction: { actual: 'satisfied', proposed: 'satisfied' },
    verification: 'verified',
    attention: 'none',
    statusLabels: ['依赖关系'],
    accessibleText: `${sourceNodeId} 依赖 ${targetNodeId}`,
  };
}

function fixture(): Readonly<{
  graph: LocalPreviewGraphViewModelV2;
  overlay: LocalPreviewDiagnosticOverlayViewModelV1;
}> {
  const nodes = [
    node('package:dlc:daoyuan.alpha', 'package'),
    node('package:dlc:daoyuan.beta', 'package'),
    node('component:daoyuan.core', 'component'),
    node('package:dlc:daoyuan.unrelated', 'package'),
  ];
  const edges = [
    edge(
      'dependency:package:dlc:daoyuan.alpha->component:daoyuan.core',
      'package:dlc:daoyuan.alpha',
      'component:daoyuan.core',
    ),
    edge(
      'dependency:package:dlc:daoyuan.beta->component:daoyuan.core',
      'package:dlc:daoyuan.beta',
      'component:daoyuan.core',
    ),
  ];
  return {
    graph: {
      nodes,
      edges,
      unresolvedRelations: [{
        relationId: 'dependency:package:dlc:daoyuan.alpha->package:dlc:missing',
        kind: 'dependency',
        declaredByNodeId: 'package:dlc:daoyuan.alpha',
        targetOwnerId: 'dlc:missing',
        targetKind: 'package',
        targetNodeId: 'package:dlc:missing',
        ranges: { actual: null, proposed: '^1.0.0' },
        change: 'added',
        verification: 'verified',
        attention: 'blocked',
        accessibleText: '依赖关系指向未识别的依赖目标；需要处理',
      }],
      uninstalledComponents: [],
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
        accessibleText: '依赖图共 4 个节点、2 条关系',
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
        nodeIds: ['package:dlc:daoyuan.alpha', 'component:daoyuan.core'],
        edgeIds: ['dependency:package:dlc:daoyuan.alpha->component:daoyuan.core'],
        unresolvedRelationIds: [],
      },
      highlightedNodeIds: nodes.map(({ nodeId }) => nodeId),
      highlightedEdgeIds: edges.map(({ edgeId }) => edgeId),
      highlightedUnresolvedRelationIds: [],
      accessibleText: '发现需要处理的冲突。只高亮最小冲突关系。',
    },
  };
}

function overlaps(
  left: { position: { x: number; y: number } },
  right: { position: { x: number; y: number } },
): boolean {
  const { width, height } = dependencyGraphNodeSize;
  return left.position.x < right.position.x + width
    && right.position.x < left.position.x + width
    && left.position.y < right.position.y + height
    && right.position.y < left.position.y + height;
}

describe('layoutDependencyGraph', () => {
  it('produces identical geometry regardless of input order', async () => {
    const { graph, overlay } = fixture();
    const first = await layoutDependencyGraph(graph, overlay);
    const second = await layoutDependencyGraph({
      ...graph,
      nodes: [...graph.nodes].reverse(),
      edges: [...graph.edges].reverse(),
    }, overlay);

    expect(first.nodes.map(({ id, position }) => ({ id, position }))).toEqual(
      second.nodes.map(({ id, position }) => ({ id, position })),
    );
    expect(first.edges.map(({ id, data }) => ({ id, points: data?.points }))).toEqual(
      second.edges.map(({ id, data }) => ({ id, points: data?.points })),
    );
  });

  it('keeps one node per real entity and routes every dependency left to right', async () => {
    const { graph, overlay } = fixture();
    const layout = await layoutDependencyGraph(graph, overlay);

    expect(layout.nodes).toHaveLength(graph.nodes.length);
    expect(layout.nodes.map(({ id }) => id)).not.toContain('package:dlc:missing');
    expect(layout.edges).toHaveLength(graph.edges.length);

    const positionById = new Map(layout.nodes.map((item) => [item.id, item.position]));
    for (const item of layout.edges) {
      const source = positionById.get(item.source);
      const target = positionById.get(item.target);
      expect(source).toBeDefined();
      expect(target).toBeDefined();
      if (item.data?.viewModel.kind === 'dependency') {
        expect(source!.x).toBeLessThan(target!.x);
      }
      const points = item.data?.points ?? [];
      expect(points.length).toBeGreaterThanOrEqual(2);
      expect(points[0]!.x).toBeGreaterThanOrEqual(source!.x);
      expect(points[points.length - 1]!.x).toBeLessThanOrEqual(
        target!.x + dependencyGraphNodeSize.width,
      );
    }
  });

  it('packs nodes without overlaps', async () => {
    const { graph, overlay } = fixture();
    const layout = await layoutDependencyGraph(graph, overlay);

    for (let index = 0; index < layout.nodes.length; index += 1) {
      for (let other = index + 1; other < layout.nodes.length; other += 1) {
        expect(overlaps(layout.nodes[index]!, layout.nodes[other]!)).toBe(false);
      }
    }
  });

  it('counts unresolved relations on the declaring node without adding nodes', async () => {
    const { graph, overlay } = fixture();
    const layout = await layoutDependencyGraph(graph, overlay);

    const declaring = layout.nodes.find(({ id }) => id === 'package:dlc:daoyuan.alpha');
    expect(declaring?.data.unresolvedCount).toBe(1);
    expect(layout.nodes.find(({ id }) => id === 'package:dlc:daoyuan.beta')
      ?.data.unresolvedCount).toBe(0);
  });

  it('limits conflict highlighting to the explicit minimum conflict set', async () => {
    const { graph, overlay } = fixture();
    const layout = await layoutDependencyGraph(graph, overlay);

    expect(layout.nodes.filter(({ data }) => data.highlighted).map(({ id }) => id)).toEqual(
      [...overlay.minimumConflict!.nodeIds].sort(),
    );
    expect(layout.edges.filter(({ data }) => data?.highlighted).map(({ id }) => id)).toEqual(
      overlay.minimumConflict!.edgeIds,
    );
  });

  it('does not present derived conflict references as an explicit minimum set', async () => {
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
    const layout = await layoutDependencyGraph(graph, derivedOverlay);

    expect(layout.nodes.filter(({ data }) => data.highlighted).map(({ id }) => id)).toEqual(
      [...overlay.highlightedNodeIds].sort(),
    );
    expect(layout.edges.filter(({ data }) => data?.highlighted).map(({ id }) => id)).toEqual(
      overlay.highlightedEdgeIds,
    );
  });
});
