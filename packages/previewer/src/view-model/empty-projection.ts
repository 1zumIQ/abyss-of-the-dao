import type { LocalPreviewNoVerdictReason } from '@daoyuan/previewer/domain/verdict';

import type { LocalPreviewProjectionV1 } from './contracts';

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
    replacements: emptyList<
      LocalPreviewProjectionV1['graph']['replacements'][number]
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
      packagesToInstall: 0,
      packagesToUninstall: 0,
    }),
  });
  const diff = Object.freeze({
    groups: emptyList<LocalPreviewProjectionV1['diff']['groups'][number]>(),
    summary: Object.freeze({
      hasChanges: false,
      changedNodes: 0,
      changedEntries: 0,
      unchangedNodes: 0,
    }),
  });
  const overlay = Object.freeze({
    state: reason === 'checking' ? 'checking' as const : 'no-verdict' as const,
    ariaLive: 'polite' as const,
    items: emptyList<LocalPreviewProjectionV1['overlay']['items'][number]>(),
    minimumConflict: null,
    highlightedNodeIds: emptyList<string>(),
    highlightedEdgeIds: emptyList<string>(),
    highlightedUnresolvedRelationIds: emptyList<string>(),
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

/** Immutable local state before startup and after disposal. No Worker payload has been received. */
export function emptyPreviewState(reason: 'initializing' | 'ended-reload-required') {
  const readOnly = reason === 'ended-reload-required';
  return Object.freeze({
    analysis: Object.freeze({ status: 'no-verdict' as const, verdict: null, reason }),
    readOnly, card: null, baseline: 0, undoDepth: 0, packageIntentDirection: null,
    projection: createEmptyLocalPreviewProjectionV1(readOnly ? 'snapshot-expired' : 'pending-card-context'),
  });
}
