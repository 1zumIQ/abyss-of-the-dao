import {
  hasLocalPreviewPackageContentChangesV1,
  type LocalPreviewDiffV1,
  type LocalPreviewEntryDiffV1,
  type LocalPreviewPackageContentInventoryV1,
  type LocalPreviewNodeDiffV1,
  type LocalPreviewRuntimeStatusV1,
  type VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

import type { LocalPreviewGraphViewModelV1 } from './graph';
import { assertLocalPreviewViewModelProfileV1 } from './profile';
import {
  compareViewModelText,
  freezeLocalPreviewViewModel,
  localPreviewEnabledLabel,
  localPreviewViewModelAccessibleNodeTitle,
  localPreviewViewModelNodeId,
} from './shared';

export const localPreviewUnifiedDiffGroupOrderV1 = [
  'added',
  'version-changed',
  'removed',
  'settings-changed',
] as const;

export type LocalPreviewUnifiedDiffGroupIdV1 =
  typeof localPreviewUnifiedDiffGroupOrderV1[number];

export const localPreviewUnifiedEntryDiffGroupOrderV1 = [
  'added',
  'removed',
  'enabled-changed',
  'content-changed',
] as const;

export type LocalPreviewUnifiedEntryDiffGroupIdV1 =
  typeof localPreviewUnifiedEntryDiffGroupOrderV1[number];

export type LocalPreviewUnifiedEntryDiffItemV1 = Readonly<{
  entryId: string;
  kind: string;
  change: LocalPreviewUnifiedEntryDiffGroupIdV1;
  beforeEnabled: boolean | null;
  afterEnabled: boolean | null;
  beforeDefaultEnabled: boolean | null;
  afterDefaultEnabled: boolean | null;
  contentChangedFromInstalled?: boolean;
  componentReplacement?: boolean;
  accessibleText: string;
}>;

export type LocalPreviewUnifiedEntryDiffGroupV1 = Readonly<{
  groupId: LocalPreviewUnifiedEntryDiffGroupIdV1;
  label: string;
  items: readonly LocalPreviewUnifiedEntryDiffItemV1[];
}>;

export type LocalPreviewUnifiedNodeDiffItemV1 = Readonly<{
  nodeId: string;
  kind: LocalPreviewNodeDiffV1['kind'];
  ownerId: string;
  title: string;
  groupId: LocalPreviewUnifiedDiffGroupIdV1;
  beforeVersion: string | null;
  afterVersion: string | null;
  beforeRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  afterRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  beforeInstallationOwnership: 'manual' | 'automatic' | null;
  afterInstallationOwnership: 'manual' | 'automatic' | null;
  hardPinned: boolean;
  hardExcluded: boolean;
  componentReplacement: boolean;
  provenance: LocalPreviewNodeDiffV1['provenance'];
  entryGroups: readonly LocalPreviewUnifiedEntryDiffGroupV1[];
  statusLabel: string;
  accessibleText: string;
}>;

export type LocalPreviewUnifiedNodeDiffGroupV1 = Readonly<{
  groupId: LocalPreviewUnifiedDiffGroupIdV1;
  label: string;
  items: readonly LocalPreviewUnifiedNodeDiffItemV1[];
}>;

export type LocalPreviewUnifiedDiffViewModelV1 = Readonly<{
  groups: readonly LocalPreviewUnifiedNodeDiffGroupV1[];
  summary: Readonly<{
    hasChanges: boolean;
    changedNodes: number;
    changedEntries: number;
    unchangedNodes: number;
    accessibleText: string;
  }>;
}>;

export type LocalPreviewUnifiedDiffViewModelInputV1 = Readonly<{
  diff: LocalPreviewDiffV1;
  graph?: LocalPreviewGraphViewModelV1 | null;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
}>;

const nodeGroupLabels = {
  added: "Activation or installation prepared",
  'version-changed': "Will change version",
  removed: "Will deactivate or uninstall",
  'settings-changed': "Settings adjusted",
} as const satisfies Readonly<Record<LocalPreviewUnifiedDiffGroupIdV1, string>>;

const entryGroupLabels = {
  added: "Entry added",
  removed: "Entry removed",
  'enabled-changed': "Entry adjusted",
  'content-changed': "Component content replaced",
} as const satisfies Readonly<Record<LocalPreviewUnifiedEntryDiffGroupIdV1, string>>;

function nodeGroupId(
  node: LocalPreviewNodeDiffV1,
  hasContentChanges: boolean,
): LocalPreviewUnifiedDiffGroupIdV1 | null {
  if (node.replacementToId) return null;
  if (node.change !== 'unchanged') return node.change;
  return node.runtimeStatusChanged
    || node.installationOwnershipChanged
    || hasContentChanges
    || node.entries.some(({ change }) => change !== 'unchanged')
    ? 'settings-changed'
    : null;
}

function entryAccessibleTitle(entry: LocalPreviewEntryDiffV1): string {
  if (entry.kind === 'worldbook') return "Worldbook entry";
  if (entry.kind === 'character') return "Character entry";
  if (entry.kind === 'regex') return "Regex entry";
  return "Content entry";
}

function entryAccessibleText(
  entry: LocalPreviewEntryDiffV1,
  contentChangedFromInstalled: boolean,
  ownerKind: LocalPreviewNodeDiffV1['kind'],
): string {
  const title = entryAccessibleTitle(entry);
  if (entry.change === 'added') {
    return `Add ${title}, ${localPreviewEnabledLabel(entry.afterEnabled)}`;
  }
  if (entry.change === 'removed') {
    return ownerKind === 'component'
      ? `Deactivate ${title}, previously ${localPreviewEnabledLabel(entry.beforeEnabled)}`
      : `Remove ${title}, previously ${localPreviewEnabledLabel(entry.beforeEnabled)}`;
  }
  const switchDescription = entry.beforeEnabled === entry.afterEnabled
    ? null
    : `Change ${title} from ${localPreviewEnabledLabel(entry.beforeEnabled)} to ${localPreviewEnabledLabel(entry.afterEnabled)}`;
  const contentDescription = contentChangedFromInstalled
    ? `${title} content was restored to the original in this preview`
    : entry.change === 'content-changed'
      ? `${title} content will switch to the selected component implementation`
    : null;
  return [switchDescription, contentDescription].filter(Boolean).join('，');
}

function entryGroups(
  entries: readonly LocalPreviewEntryDiffV1[],
  packageContent: LocalPreviewPackageContentInventoryV1 | undefined,
  ownerKind: LocalPreviewNodeDiffV1['kind'],
): readonly LocalPreviewUnifiedEntryDiffGroupV1[] {
  const contentChanges = new Map(packageContent?.entries
    .filter(({ contentChangedFromActual }) => contentChangedFromActual)
    .map((entry) => [entry.entryId, entry] as const) ?? []);
  const changed = entries.filter((entry): entry is LocalPreviewEntryDiffV1 & Readonly<{
    change: LocalPreviewUnifiedEntryDiffGroupIdV1;
  }> => entry.change !== 'unchanged');
  const changedByEntryId = new Map(changed.map((entry) => (
    [entry.entryId, entry] as const
  )));
  for (const content of contentChanges.values()) {
    if (changedByEntryId.has(content.entryId)) continue;
    changedByEntryId.set(content.entryId, {
      entryId: content.entryId,
      kind: content.kind,
      change: 'enabled-changed',
      beforeEnabled: content.actualEnabled,
      afterEnabled: content.proposedEnabled,
      beforeDefaultEnabled: content.defaultEnabled,
      afterDefaultEnabled: content.defaultEnabled,
    });
  }
  return localPreviewUnifiedEntryDiffGroupOrderV1.flatMap((groupId) => {
    const items = [...changedByEntryId.values()]
      .filter(({ change }) => change === groupId)
      .sort((left, right) => (
        compareViewModelText(left.kind, right.kind)
        || compareViewModelText(left.entryId, right.entryId)
      ))
      .map((entry): LocalPreviewUnifiedEntryDiffItemV1 => {
        const contentChangedFromInstalled = contentChanges.has(entry.entryId);
        const componentReplacement = entry.change === 'content-changed';
        return {
          entryId: entry.entryId,
          kind: entry.kind,
          change: entry.change,
          beforeEnabled: entry.beforeEnabled,
          afterEnabled: entry.afterEnabled,
          beforeDefaultEnabled: entry.beforeDefaultEnabled,
          afterDefaultEnabled: entry.afterDefaultEnabled,
          contentChangedFromInstalled,
          componentReplacement,
          accessibleText: entryAccessibleText(
            entry,
            contentChangedFromInstalled,
            ownerKind,
          ),
        };
      });
    return items.length > 0
      ? [{
          groupId,
          label: groupId === 'removed' && ownerKind === 'component'
            ? "Deactivate entry"
            : entryGroupLabels[groupId],
          items,
        }]
      : [];
  });
}

function statusLabel(
  groupId: LocalPreviewUnifiedDiffGroupIdV1,
  node: LocalPreviewNodeDiffV1,
): string {
  if (node.replacementFromId) {
    return `Will switch from ${node.replacementFromId} to the current component`;
  }
  if (groupId === 'added') {
    const action = node.kind === 'component' ? "Activation prepared" : "Installation prepared";
    return node.afterVersion ? `${action} v${node.afterVersion}` : action;
  }
  if (groupId === 'removed') {
    if (node.kind === 'component') return "Will deactivate the component";
    return node.beforeVersion ? `Will uninstall v${node.beforeVersion}` : "Will uninstall";
  }
  if (groupId === 'version-changed') {
    return `Will replace v${node.beforeVersion ?? "Unknown"} with v${node.afterVersion ?? "Unknown"}`;
  }
  if (node.runtimeStatusChanged) {
    return `Runtime status will change from ${runtimeStatusLabel(node.beforeRuntimeStatus, node.kind)} to ${runtimeStatusLabel(node.afterRuntimeStatus, node.kind)}`;
  }
  if (node.installationOwnershipChanged) {
    return node.afterInstallationOwnership === 'manual'
      ? "Will change to manual installation"
      : "Will change to automatic installation";
  }
  return "Entry settings adjusted";
}

function runtimeStatusLabel(
  status: LocalPreviewRuntimeStatusV1 | null,
  kind: LocalPreviewNodeDiffV1['kind'],
): string {
  if (status === 'enabled') return "Enabled";
  if (status === 'mixed') return "Partly enabled";
  if (status === 'disabled') return "All disabled";
  if (status === 'unknown') return "Unconfirmed";
  return kind === 'component' ? "Inactive" : "Not installed";
}

function nodeAccessibleText(
  title: string,
  status: string,
  node: LocalPreviewNodeDiffV1,
  changedEntries: number,
): string {
  const details = [status];
  if (node.hardPinned) details.push("Version locked");
  if (node.hardExcluded) {
    details.push(node.kind === 'component' ? "Explicitly deactivated" : "Explicitly removed");
  }
  if (node.installationOwnershipChanged) {
    details.push(
      node.afterInstallationOwnership === 'manual'
        ? "Change to manual installation"
        : "Change to automatic installation",
    );
  }
  if (changedEntries > 0) details.push(`${changedEntries} entry changes`);
  return `${title}，${details.join('，')}`;
}

/** Builds the one grouped, stable, screen-reader-ready current-to-adjusted diff. */
export function createLocalPreviewUnifiedDiffViewModelV1(
  input: LocalPreviewUnifiedDiffViewModelInputV1,
): LocalPreviewUnifiedDiffViewModelV1 {
  // The diff's node list is the graph's own node set (`assertDiffCoversState`
  // proves the equality), so the graph assertion has already bounded it.
  assertLocalPreviewViewModelProfileV1(
    'diffEntryItems',
    input.diff.nodes.reduce((count, node) => count + node.entries.filter(
      ({ change }) => change !== 'unchanged',
    ).length, 0),
  );
  const titleByNodeId = new Map((input.graph?.nodes ?? []).map(({ nodeId, title }) => (
    [nodeId, title] as const
  )));
  const items = input.diff.nodes.flatMap((node): LocalPreviewUnifiedNodeDiffItemV1[] => {
    const packageContent = node.kind === 'package' && node.beforeVersion !== null
      ? input.packageContent?.get(`${node.id}\u0000${node.beforeVersion}`)
      : undefined;
    const hasContentChanges = packageContent !== undefined
      && hasLocalPreviewPackageContentChangesV1(packageContent);
    const groupId = nodeGroupId(node, hasContentChanges);
    if (groupId === null) return [];
    const nodeId = localPreviewViewModelNodeId(node.kind, node.id);
    const title = titleByNodeId.get(nodeId) ?? localPreviewViewModelAccessibleNodeTitle(
      node.kind,
      node.id,
      node.afterVersion ?? node.beforeVersion,
      input.registryIndex,
    );
    const groups = entryGroups(node.entries, packageContent, node.kind);
    const changedEntries = groups.reduce((count, group) => count + group.items.length, 0);
    const status = statusLabel(groupId, node);
    return [{
      nodeId,
      kind: node.kind,
      ownerId: node.id,
      title,
      groupId,
      beforeVersion: node.beforeVersion,
      afterVersion: node.afterVersion,
      beforeRuntimeStatus: node.beforeRuntimeStatus,
      afterRuntimeStatus: node.afterRuntimeStatus,
      beforeInstallationOwnership: node.beforeInstallationOwnership,
      afterInstallationOwnership: node.afterInstallationOwnership,
      hardPinned: node.hardPinned,
      hardExcluded: node.hardExcluded,
      componentReplacement: node.replacementFromId != null,
      provenance: node.provenance,
      entryGroups: groups,
      statusLabel: status,
      accessibleText: nodeAccessibleText(
        title,
        status,
        node,
        changedEntries,
      ),
    }];
  });
  const groups = localPreviewUnifiedDiffGroupOrderV1.flatMap((groupId) => {
    const groupItems = items
      .filter((item) => item.groupId === groupId)
      .sort((left, right) => (
        compareViewModelText(left.kind, right.kind)
        || compareViewModelText(left.ownerId, right.ownerId)
      ));
    return groupItems.length > 0
      ? [{ groupId, label: nodeGroupLabels[groupId], items: groupItems }]
      : [];
  });
  const changedEntries = items.reduce((count, item) => count + item.entryGroups.reduce(
    (entryCount, group) => entryCount + group.items.length,
    0,
  ), 0);
  assertLocalPreviewViewModelProfileV1('diffEntryItems', changedEntries);
  const unchangedNodes = input.diff.nodes.length - items.length;
  const summary = {
    hasChanges: items.length > 0,
    changedNodes: items.length,
    changedEntries,
    unchangedNodes,
    accessibleText: items.length === 0
      ? "No pending adjustments"
      : `${items.length} adjustments in total, affecting ${changedEntries} entries`,
  };
  return freezeLocalPreviewViewModel({ groups, summary }) as LocalPreviewUnifiedDiffViewModelV1;
}
