import type {
  LocalPreviewDiagnosticOverlayViewModelV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

/** Diagnostic highlighting narrows to the explicit minimal conflict set when available. */
export function overlayHighlightReferences(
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

export type DependencyGraphFocus = Readonly<{
  kind: 'node' | 'edge';
  id: string;
}>;

export type DependencyGraphNeighborhood = Readonly<{
  nodeIds: ReadonlySet<string>;
  edgeIds: ReadonlySet<string>;
}>;

/**
 * Focus a node's immediate edges and neighbors, or an edge and both endpoints. Highlight who depends on shared
 * content while dimming unrelated elements.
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
