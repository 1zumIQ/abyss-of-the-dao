import type {
  LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain';

import type { LocalPreviewProjectionV1 } from './contracts';
import { localPreviewNoVerdictPresentationV1 } from './no-verdict-presentation';

function emptyList<Item>(): Item[] {
  const values: Item[] = [];
  Object.freeze(values);
  return values;
}

/**
 * Creates the dependency-light empty projection used before Preview runtime
 * activation. Keep this leaf free of projection, graph, diff, and schema
 * implementations so mounting the consumer layout cannot pull them eagerly.
 */
export function createEmptyLocalPreviewProjectionV1(
  reason: LocalPreviewNoVerdictReason = 'pending-card-context',
): LocalPreviewProjectionV1 {
  const diagnosticCodes = emptyList<
    LocalPreviewProjectionV1['graph']['verdict']['diagnosticCodes'][number]
  >();
  const verdict = Object.freeze({
    status: 'no-verdict' as const,
    verdict: null,
    reason,
    diagnosticCodes,
  });
  const graph = Object.freeze({
    nodes: emptyList<LocalPreviewProjectionV1['graph']['nodes'][number]>(),
    edges: emptyList<LocalPreviewProjectionV1['graph']['edges'][number]>(),
    unresolvedRelations: emptyList<
      LocalPreviewProjectionV1['graph']['unresolvedRelations'][number]
    >(),
    componentChoices: emptyList<
      LocalPreviewProjectionV1['graph']['componentChoices'][number]
    >(),
    verdict,
    summary: Object.freeze({
      nodeCount: 0,
      edgeCount: 0,
      addedNodes: 0,
      removedNodes: 0,
      changedNodes: 0,
      conflictNodes: 0,
      blockedNodes: 0,
      unresolvedRelations: 0,
      accessibleText:
        "Dependency graph: 0 nodes and 0 relations; 0 components to activate, 0 character pool options to switch, 0 extensions to install, 0 components to deactivate, 0 extensions to uninstall, 0 adjustments, 0 items requiring action",
    }),
  });
  const diff = Object.freeze({
    groups: emptyList<LocalPreviewProjectionV1['diff']['groups'][number]>(),
    summary: Object.freeze({
      hasChanges: false,
      changedNodes: 0,
      changedEntries: 0,
      unchangedNodes: 0,
      accessibleText: "No pending adjustments",
    }),
  });
  const { title, description } = localPreviewNoVerdictPresentationV1[reason];
  const overlay = Object.freeze({
    state: reason === 'checking' ? 'checking' as const : 'no-verdict' as const,
    title,
    description,
    ariaLive: 'polite' as const,
    items: emptyList<LocalPreviewProjectionV1['overlay']['items'][number]>(),
    minimumConflict: null,
    highlightedNodeIds: emptyList<string>(),
    highlightedEdgeIds: emptyList<string>(),
    highlightedUnresolvedRelationIds: emptyList<string>(),
    accessibleText: `${title}。${description}`,
  });

  return Object.freeze({
    kind: 'empty',
    closure: null,
    packages: emptyList<LocalPreviewProjectionV1['packages'][number]>(),
    capabilities: Object.freeze({ repair: false, tavernApply: null }),
    graph,
    diff,
    overlay,
  });
}
