import { workshopPackageLocalNameOf, workshopPublisherIdAbbreviation } from '@daoyuan/content/workshop-identity';
import type { MessageParameters } from '@daoyuan/i18n/core';

import type { configurationWorkbenchMessages } from '@daoyuan/previewer/ui/configuration-messages';
import type {
  ConfigurationItemStatusV1,
  ConfigurationItemTypeV1,
  ConfigurationOverviewGroupNodeV1,
  ConfigurationOverviewItemNodeV1,
  LocalPreviewGraphNodeViewModelV1,
  LocalPreviewGraphUnresolvedRelationV1,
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

export type ConfigurationStatusNode = Pick<
  LocalPreviewGraphNodeViewModelV1,
  | 'statusLabels'
  | 'statusTokens'
  | 'availableUpdateVersion'
  | 'attention'
  | 'change'
  | 'changedEntryCount'
  | 'hardPinned'
  | 'membership'
  | 'required'
>;

/**
 * An adjusted item the adjustments take out: "Will uninstall" or "Will deactivate". Its dot and status read muted,
 * as the boards draw an item on its way out, rather than in the adjusted gold.
 */
export function configurationItemRemoving(node: Pick<ConfigurationStatusNode, 'membership'>, status: ConfigurationItemStatusV1): boolean {
  return status === 'changed' && node.membership.actual && !node.membership.proposed;
}

/**
 * One short status for a card or list row, in the board's words: "Conflict", "Install · conflict", "Requires 藏道书阁",
 * "Will uninstall", "Version locked", "2 adjusted", "Update 1.4.0", "Required" and "Activated". `requires` names
 * what a missing requirement leaves unselected. A phone card's 140px says less, as its board does: "Conflict" for an
 * install too, "Missing 1", "Locked" and "Update"; `phone.missing` counts the requirements left unselected.
 */
export function configurationItemStatusText(
  node: ConfigurationStatusNode,
  status: ConfigurationItemStatusV1,
  graphT: LocalPreviewGraphTranslator,
  t: ConfigurationTranslator,
  requires: string | null = null,
  phone: Readonly<{ missing: number }> | null = null,
): string {
  const label = STATUS_LABEL_PRIORITY.find((candidate) => node.statusLabels.includes(candidate));
  const installing = !node.membership.actual && node.membership.proposed;
  if (status === 'action') {
    const conflict = node.attention === 'conflict' || node.statusTokens.includes('conflict') || label === 'conflicting';
    if (conflict) return t(installing && !phone ? 'status.installConflict' : 'status.conflict');
    if (phone && phone.missing > 0) return t('phone.status.missing', { count: phone.missing });
    if (requires !== null) return t('status.requires', { name: requires });
    return label === 'action-required' ? graphT('graph.nodeStatus.action-required') : t('status.action');
  }
  if (status === 'changed') {
    if (installing) return t('status.install');
    if (node.membership.actual && !node.membership.proposed) {
      return graphT(label === 'will-deactivate' ? 'graph.nodeStatus.will-deactivate' : 'graph.nodeStatus.will-uninstall');
    }
    if (node.change === 'version-changed') {
      if (phone && node.hardPinned) return t('phone.status.locked');
      return graphT(node.hardPinned ? 'graph.nodeStatus.version-locked' : 'graph.nodeStatus.will-change-version');
    }
    if (node.changedEntryCount > 0) return t('status.adjusted', { count: node.changedEntryCount });
  }
  if (status === 'ok' || status === 'changed') {
    if (node.availableUpdateVersion !== null) {
      return phone ? t('phone.status.update') : t('status.update', { version: node.availableUpdateVersion });
    }
    if (node.required) return t('status.required');
  }
  if (label === undefined) return t(`status.${status}`);
  if (label === 'update-available') return phone ? t('phone.status.update') : t('status.update', { version: node.availableUpdateVersion ?? '' });
  if (label === 'installed') return graphT('graph.nodeStatus.activated');
  return graphT(`graph.nodeStatus.${label}`);
}

/** The first requirement an item declares that is not selected. */
export function configurationMissingRelation(
  graph: Readonly<{ unresolvedRelations: readonly LocalPreviewGraphUnresolvedRelationV1[] }>,
  nodeId: string,
): LocalPreviewGraphUnresolvedRelationV1 | undefined {
  return graph.unresolvedRelations.find((relation) => (
    relation.kind === 'dependency' && relation.declaredByNodeId === nodeId
  ));
}

/** What an item requires that is not selected, by the target's owner ID: the name a missing card shows. */
export function configurationMissingTarget(
  graph: Readonly<{ unresolvedRelations: readonly LocalPreviewGraphUnresolvedRelationV1[] }>,
  nodeId: string,
): string | null {
  return configurationMissingRelation(graph, nodeId)?.targetOwnerId ?? null;
}

/** A declared range as the board writes it: "≥0.3.0" for ">=0.3.0", "any version" for "*". */
export function configurationRangeText(range: string, t: ConfigurationTranslator): string {
  const trimmed = range.trim();
  if (trimmed === '' || trimmed === '*') return t('checks.anyVersion');
  return trimmed.replace(/>=\s*/gu, '≥').replace(/<=\s*/gu, '≤');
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

/** A publisher as a byline: "by 清风", or Official. */
export function configurationPublisherText(key: string, name: string | null, t: ConfigurationTranslator): string {
  if (key === 'official') return t('publisher.official');
  return t('publisher.id', { id: configurationPublisherName(key, name, t) });
}

/**
 * A publisher's name alone, as a list row's second column and the publisher filter show it: Official for DLC, the
 * name the Registry publishes from the publisher's Discord account, or a shortened publisher ID for a MOD the
 * Registry no longer lists.
 */
export function configurationPublisherName(key: string, name: string | null, t: ConfigurationTranslator): string {
  if (key === 'official') return t('publisher.official');
  if (name !== null) return name;
  return workshopPublisherIdAbbreviation(key);
}

/**
 * An item's ID as its identity line shows it: a package by the local name its author chose ("azure_cloud_sect"),
 * a component by its whole ID. Names may repeat across publishers, so the whole ID stays in the title.
 */
export function configurationIdText(node: Pick<LocalPreviewGraphNodeViewModelV1, 'kind' | 'ownerId'>): string {
  return node.kind === 'package' ? workshopPackageLocalNameOf(node.ownerId) : node.ownerId;
}
