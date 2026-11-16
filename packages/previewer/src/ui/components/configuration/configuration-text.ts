import type { MessageParameters } from '@daoyuan/i18n/core';

import type { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type {
  ConfigurationItemStatusV1,
  ConfigurationItemTypeV1,
  ConfigurationOverviewGroupNodeV1,
  ConfigurationOverviewItemNodeV1,
  LocalPreviewGraphNodeViewModelV1,
} from '@daoyuan/previewer/view-model';

import type { LocalPreviewGraphTranslator } from '../graph-text';

export type ConfigurationTranslator = (
  key: keyof typeof configurationWorkbenchMessages.en,
  params?: MessageParameters,
) => string;

/** Status labels in the order a card shows the first one present. */
const STATUS_LABEL_PRIORITY = [
  'action-required',
  'conflicting',
  'will-uninstall',
  'will-deactivate',
  'installation-prepared',
  'activation-prepared',
  'will-switch',
  'switch-prepared',
  'will-change-version',
  'version-locked',
  'adjusted',
  'update-available',
  'runtime-mixed',
  'runtime-disabled',
  'runtime-unknown',
  'warning-relation',
  'warning-content',
  'warning-entry',
  'warning-environment',
  'warning-coverage',
  'warning-version',
  'warning-unconfirmed',
  'role-pool-current',
  'installed',
  'activated',
] as const satisfies readonly LocalPreviewGraphNodeViewModelV1['statusLabels'][number][];

/** One short status for a card or list row, from the labels the graph already carries. */
export function configurationItemStatusText(
  node: Pick<LocalPreviewGraphNodeViewModelV1, 'statusLabels' | 'availableUpdateVersion'>,
  status: ConfigurationItemStatusV1,
  graphT: LocalPreviewGraphTranslator,
  t: ConfigurationTranslator,
): string {
  const label = STATUS_LABEL_PRIORITY.find((candidate) => node.statusLabels.includes(candidate));
  if (status === 'action' && label !== 'action-required' && label !== 'conflicting') return t('status.action');
  if (label === undefined) return t(`status.${status}`);
  if (label === 'update-available') {
    return graphT('update_available_vvalue', { value1: node.availableUpdateVersion ?? '' });
  }
  return graphT(`graph.nodeStatus.${label}`);
}

export function configurationTypeText(type: ConfigurationItemTypeV1, t: ConfigurationTranslator): string {
  return t(`type.${type}`);
}

export function configurationItemVersion(node: Pick<LocalPreviewGraphNodeViewModelV1, 'versions'>): string | null {
  const version = node.versions.proposed ?? node.versions.actual;
  return version === null ? null : `v${version}`;
}

/** A card's facts line: adjusted entries and how many items build on it. */
export function configurationItemFacts(item: ConfigurationOverviewItemNodeV1, t: ConfigurationTranslator): string {
  const facts: string[] = [];
  if (item.node.changedEntryCount > 0) facts.push(t('node.entriesAdjusted', { count: item.node.changedEntryCount }));
  if (item.dependentCount > 0) facts.push(t('node.usedBy', { count: item.dependentCount }));
  return facts.join(' · ');
}

export function configurationGroupName(group: ConfigurationOverviewGroupNodeV1, t: ConfigurationTranslator): string {
  return t(`group.name.${group.type}`, { count: group.memberNodeIds.length });
}

/** What the members build on, as the group card's status: "need only 道源核心". */
export function configurationGroupStatus(
  group: ConfigurationOverviewGroupNodeV1,
  labelOf: (nodeId: string) => string,
  anchorIsCore: (nodeId: string) => boolean,
  t: ConfigurationTranslator,
): string {
  const [first, ...rest] = group.anchorNodeIds;
  if (first === undefined) return t('group.buildOnNothing');
  if (rest.length > 0) return t('group.buildOnMore', { anchor: labelOf(first), count: rest.length });
  return group.direct && anchorIsCore(first)
    ? t('group.needOnly', { anchor: labelOf(first) })
    : t('group.buildOn', { anchor: labelOf(first) });
}

export function configurationGroupTitle(
  group: ConfigurationOverviewGroupNodeV1,
  labelOf: (nodeId: string) => string,
  anchorIsCore: (nodeId: string) => boolean,
  t: ConfigurationTranslator,
): string {
  return `${configurationGroupName(group, t)} ${configurationGroupStatus(group, labelOf, anchorIsCore, t)}`;
}

/** Up to two notable counts of a group, or that all members are enabled. */
export function configurationGroupFacts(group: ConfigurationOverviewGroupNodeV1, t: ConfigurationTranslator): string {
  const facts: string[] = [];
  if (group.counts.mixed > 0) facts.push(t('group.mixed', { count: group.counts.mixed }));
  if (group.counts.updates > 0) facts.push(t('group.updates', { count: group.counts.updates }));
  if (group.counts.warnings > 0) facts.push(t('group.warnings', { count: group.counts.warnings }));
  return facts.length > 0 ? facts.slice(0, 2).join(' · ') : t('group.allEnabled');
}

/** A publisher's name. Display names are not in the projection yet, so MODs show a shortened publisher ID. */
export function configurationPublisherText(key: string, t: ConfigurationTranslator): string {
  if (key === 'official') return t('publisher.official');
  return t('publisher.id', { id: key.length > 12 ? `${key.slice(0, 11)}…` : key });
}
