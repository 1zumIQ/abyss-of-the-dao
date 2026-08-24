import type {
  LocalPreviewNoVerdictReason,
} from '@/modules/local-preview/domain';

import type { LocalPreviewProjectionV3 } from './contracts';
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
export function createEmptyLocalPreviewProjectionV3(
  reason: LocalPreviewNoVerdictReason = 'pending-card-context',
): LocalPreviewProjectionV3 {
  const diagnosticCodes = emptyList<
    LocalPreviewProjectionV3['graph']['verdict']['diagnosticCodes'][number]
  >();
  const verdict = Object.freeze({
    status: 'no-verdict' as const,
    verdict: null,
    reason,
    diagnosticCodes,
  });
  const graph = Object.freeze({
    nodes: emptyList<LocalPreviewProjectionV3['graph']['nodes'][number]>(),
    edges: emptyList<LocalPreviewProjectionV3['graph']['edges'][number]>(),
    unresolvedRelations: emptyList<
      LocalPreviewProjectionV3['graph']['unresolvedRelations'][number]
    >(),
    componentChoices: emptyList<
      LocalPreviewProjectionV3['graph']['componentChoices'][number]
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
        '依赖图共 0 个节点、0 条关系；准备激活组件 0 项，准备切换角色池方案 0 项，准备安装扩展 0 项，将停用组件 0 项，将卸载扩展 0 项，已调整 0 项，需要处理 0 项',
    }),
  });
  const diff = Object.freeze({
    groups: emptyList<LocalPreviewProjectionV3['diff']['groups'][number]>(),
    summary: Object.freeze({
      hasChanges: false,
      changedNodes: 0,
      changedEntries: 0,
      unchangedNodes: 0,
      accessibleText: '当前没有准备中的调整',
    }),
  });
  const { title, description } = localPreviewNoVerdictPresentationV1[reason];
  const overlay = Object.freeze({
    state: reason === 'checking' ? 'checking' as const : 'no-verdict' as const,
    title,
    description,
    ariaLive: 'polite' as const,
    items: emptyList<LocalPreviewProjectionV3['overlay']['items'][number]>(),
    minimumConflict: null,
    highlightedNodeIds: emptyList<string>(),
    highlightedEdgeIds: emptyList<string>(),
    highlightedUnresolvedRelationIds: emptyList<string>(),
    accessibleText: `${title}。${description}`,
  });

  return Object.freeze({
    kind: 'empty',
    packages: emptyList<LocalPreviewProjectionV3['packages'][number]>(),
    capabilities: Object.freeze({ repair: false, tavernApply: null }),
    graph,
    diff,
    overlay,
  });
}
