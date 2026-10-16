import type { MessageParameters } from '@daoyuan/i18n/core';

import type { localPreviewGraphMessages } from '@/modules/local-preview/ui/components/graph-messages';
import type {
  LocalPreviewGraphComponentChoiceV1,
  LocalPreviewGraphEdgeViewModelV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphUnresolvedRelationV1,
  LocalPreviewGraphViewModelV1,
} from '@/modules/local-preview/ui/view-model';

export type LocalPreviewGraphTranslator = (
  key: keyof typeof localPreviewGraphMessages.en,
  params?: MessageParameters,
) => string;

/** Formats the locale-free status ids the graph view model carries, in the translator's locale. */
function nodeStatusLabelText(
  node: Pick<LocalPreviewGraphNodeViewModelV1, 'availableUpdateVersion'>,
  label: LocalPreviewGraphNodeViewModelV1['statusLabels'][number],
  t: LocalPreviewGraphTranslator,
): string {
  return label === 'update-available'
    ? t('update_available_vvalue', { value1: node.availableUpdateVersion ?? '' })
    : t(`graph.nodeStatus.${label}`);
}

export function localPreviewGraphEdgeStatusText(
  edge: Pick<LocalPreviewGraphEdgeViewModelV1, 'statusLabels'>,
  t: LocalPreviewGraphTranslator,
): string {
  return edge.statusLabels
    .map((label) => t(`graph.edgeStatus.${label}`))
    .join(t('graph.separator.semicolon'));
}

export function localPreviewGraphNodeAccessibleText(
  node: Pick<LocalPreviewGraphNodeViewModelV1, 'title' | 'statusLabels' | 'availableUpdateVersion'>,
  t: LocalPreviewGraphTranslator,
): string {
  return [
    node.title,
    ...node.statusLabels.map((label) => nodeStatusLabelText(node, label, t)),
  ].join(t('graph.separator.comma'));
}

export function localPreviewGraphEdgeAccessibleText(
  edge: Pick<LocalPreviewGraphEdgeViewModelV1, 'kind' | 'statusLabels'>,
  sourceTitle: string | undefined,
  targetTitle: string | undefined,
  t: LocalPreviewGraphTranslator,
): string {
  return t('graph.accessible.edge', {
    kind: t(`graph.accessible.edgeKind.${edge.kind}`),
    source: sourceTitle ?? t('graph.accessible.unrecognizedSource'),
    target: targetTitle ?? t('graph.accessible.unrecognizedTarget'),
    labels: localPreviewGraphEdgeStatusText(edge, t),
  });
}

export function localPreviewGraphUnresolvedAccessibleText(
  relation: Pick<LocalPreviewGraphUnresolvedRelationV1, 'kind' | 'attention'>,
  sourceTitle: string | undefined,
  t: LocalPreviewGraphTranslator,
): string {
  return t('graph.accessible.unresolved', {
    source: sourceTitle ?? t('graph.accessible.unrecognizedSource'),
    kind: t(`graph.accessible.edgeKind.${relation.kind}`),
    target: t(`graph.accessible.unresolvedTarget.${relation.kind}`),
    state: t(relation.attention === 'blocked'
      ? 'graph.edgeStatus.action-required'
      : 'graph.edgeStatus.relation-unconfirmed'),
  });
}

export function localPreviewGraphComponentChoiceAccessibleText(
  choice: Pick<LocalPreviewGraphComponentChoiceV1, 'title' | 'version' | 'action' | 'actionable'>,
  t: LocalPreviewGraphTranslator,
): string {
  return t('graph.accessible.choice', {
    title: choice.title,
    version: choice.version,
    state: t(`graph.accessible.choiceState.${choice.action}`),
    capability: t(`graph.accessible.choiceCapability.${choice.action}.${choice.actionable}`),
  });
}

export function localPreviewGraphSummaryText(
  summary: LocalPreviewGraphViewModelV1['summary'],
  t: LocalPreviewGraphTranslator,
): string {
  return t('graph.accessible.summary', {
    nodes: summary.nodeCount,
    edges: summary.edgeCount,
    activate: summary.componentsToActivate,
    switch: summary.rolePoolSwitches,
    install: summary.packagesToInstall,
    deactivate: summary.componentsToDeactivate,
    uninstall: summary.packagesToUninstall,
    adjusted: summary.changedNodes,
    blocked: summary.blockedNodes,
  });
}
