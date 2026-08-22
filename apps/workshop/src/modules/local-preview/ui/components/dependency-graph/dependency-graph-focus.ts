import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV2,
} from '@/modules/local-preview/ui/view-model';

/** 诊断 overlay 驱动的高亮引用:冲突结论存在显式最小冲突集时收窄到该集合。 */
export function overlayHighlightReferences(
  graph: LocalPreviewGraphViewModelV2,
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

export type DependencyGraphFocus = Readonly<{
  kind: 'node' | 'edge';
  id: string;
}>;

export type DependencyGraphNeighborhood = Readonly<{
  nodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
}>;

/**
 * 一阶邻域聚焦:节点聚焦取与其直接相连的所有边与对端节点;边聚焦取该边与
 * 两个端点。画布借此在悬停/选中共享依赖时高亮"谁依赖它",其余元素降噪。
 */
export function focusNeighborhood(
  focus: DependencyGraphFocus,
  edges: readonly Readonly<{
    id: string;
    source: string;
    target: string;
  }>[],
): DependencyGraphNeighborhood {
  if (focus.kind === 'edge') {
    const edge = edges.find(({ id }) => id === focus.id);
    return {
      nodeIds: new Set(edge ? [edge.source, edge.target] : []),
      edgeIds: new Set(edge ? [edge.id] : []),
    };
  }
  const connected = edges.filter(({ source, target }) => (
    source === focus.id || target === focus.id
  ));
  const nodeIds = new Set<string>([focus.id]);
  for (const edge of connected) {
    nodeIds.add(edge.source);
    nodeIds.add(edge.target);
  }
  return {
    nodeIds,
    edgeIds: new Set(connected.map(({ id }) => id)),
  };
}
