import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { LocalPreviewGraphViewModelV1, LocalPreviewUnifiedDiffViewModelV1 } from './contracts';
import {
  type LocalPreviewDiffV1,
  type LocalPreviewEntryDiffV1,
  type LocalPreviewNodeDiffV1,
} from '@daoyuan/previewer/domain';
import {
  hasLocalPreviewPackageContentChangesV1,
  localPreviewPackageContentKeyV1,
  type LocalPreviewPackageContentInventoryV1,
} from '@daoyuan/previewer/domain/package-release-content';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import { assertLocalPreviewViewModelProfileV1 } from './profile';
import {
  freezeLocalPreviewViewModel,
  localPreviewViewModelNodeLabel,
  localPreviewViewModelNodeId,
} from './shared';

const localPreviewUnifiedDiffGroupOrderV1 = [
  'added',
  'version-changed',
  'removed',
  'settings-changed',
] as const;

export type LocalPreviewUnifiedDiffGroupIdV1 =
  typeof localPreviewUnifiedDiffGroupOrderV1[number];

const localPreviewUnifiedEntryDiffGroupOrderV1 = [
  'added',
  'removed',
  'enabled-changed',
  'content-changed',
] as const;

type LocalPreviewUnifiedEntryDiffGroupIdV1 =
  typeof localPreviewUnifiedEntryDiffGroupOrderV1[number];

export type LocalPreviewUnifiedNodeDiffItemV1 = LocalPreviewUnifiedDiffViewModelV1['groups'][number]['items'][number];
export type LocalPreviewUnifiedEntryDiffGroupV1 = LocalPreviewUnifiedNodeDiffItemV1['entryGroups'][number];
export type LocalPreviewUnifiedEntryDiffItemV1 = LocalPreviewUnifiedEntryDiffGroupV1['items'][number];
type LocalPreviewUnifiedNodeStatusV1 = LocalPreviewUnifiedNodeDiffItemV1['status'];

type LocalPreviewUnifiedDiffViewModelInputV1 = Readonly<{
  diff: LocalPreviewDiffV1;
  graph?: LocalPreviewGraphViewModelV1 | null;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
}>;

function nodeGroupId(
  node: LocalPreviewNodeDiffV1,
  hasContentChanges: boolean,
): LocalPreviewUnifiedDiffGroupIdV1 | null {
  if (node.change !== 'unchanged') return node.change;
  return node.runtimeStatusChanged
    || node.installationOwnershipChanged
    || hasContentChanges
    || node.entries.some(({ change }) => change !== 'unchanged')
    ? 'settings-changed'
    : null;
}

function entryGroups(
  entries: readonly LocalPreviewEntryDiffV1[],
  packageContent: LocalPreviewPackageContentInventoryV1 | undefined,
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
        compareUtf16CodeUnits(left.kind, right.kind)
        || compareUtf16CodeUnits(left.entryId, right.entryId)
      ))
      .map((entry): LocalPreviewUnifiedEntryDiffItemV1 => {
        const contentChangedFromInstalled = contentChanges.has(entry.entryId);
        return {
          entryId: entry.entryId,
          kind: entry.kind,
          change: entry.change,
          beforeEnabled: entry.beforeEnabled,
          afterEnabled: entry.afterEnabled,
          beforeDefaultEnabled: entry.beforeDefaultEnabled,
          afterDefaultEnabled: entry.afterDefaultEnabled,
          contentChangedFromInstalled,
        };
      });
    return items.length > 0 ? [{ groupId, items }] : [];
  });
}

function nodeStatus(
  groupId: LocalPreviewUnifiedDiffGroupIdV1,
  node: LocalPreviewNodeDiffV1,
): LocalPreviewUnifiedNodeStatusV1 {
  if (groupId === 'added' || groupId === 'removed' || groupId === 'version-changed') {
    return { kind: groupId };
  }
  if (node.runtimeStatusChanged) return { kind: 'runtime-changed' };
  if (node.installationOwnershipChanged) return { kind: 'ownership-changed' };
  return { kind: 'entries-adjusted' };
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
  const labelByNodeId = new Map((input.graph?.nodes ?? []).map(({ nodeId, label }) => (
    [nodeId, label] as const
  )));
  const items = input.diff.nodes.flatMap((node): LocalPreviewUnifiedNodeDiffItemV1[] => {
    const packageContent = node.kind === 'package' && node.beforeVersion !== null
      ? input.packageContent?.get(
        localPreviewPackageContentKeyV1(node.id, node.beforeVersion),
      )
      : undefined;
    const hasContentChanges = packageContent !== undefined
      && hasLocalPreviewPackageContentChangesV1(packageContent);
    const groupId = nodeGroupId(node, hasContentChanges);
    if (groupId === null) return [];
    const nodeId = localPreviewViewModelNodeId(node.kind, node.id);
    const label = labelByNodeId.get(nodeId) ?? localPreviewViewModelNodeLabel(
      node.kind,
      node.id,
      node.afterVersion ?? node.beforeVersion,
      input.registryIndex,
    );
    const groups = entryGroups(node.entries, packageContent);
    return [{
      nodeId,
      kind: node.kind,
      ownerId: node.id,
      label,
      groupId,
      beforeVersion: node.beforeVersion,
      afterVersion: node.afterVersion,
      beforeRuntimeStatus: node.beforeRuntimeStatus,
      afterRuntimeStatus: node.afterRuntimeStatus,
      beforeInstallationOwnership: node.beforeInstallationOwnership,
      afterInstallationOwnership: node.afterInstallationOwnership,
      hardPinned: node.hardPinned,
      hardExcluded: node.hardExcluded,
      provenance: node.provenance,
      entryGroups: groups,
      status: nodeStatus(groupId, node),
    }];
  });
  const groups = localPreviewUnifiedDiffGroupOrderV1.flatMap((groupId) => {
    const groupItems = items
      .filter((item) => item.groupId === groupId)
      .sort((left, right) => (
        compareUtf16CodeUnits(left.kind, right.kind)
        || compareUtf16CodeUnits(left.ownerId, right.ownerId)
      ));
    return groupItems.length > 0 ? [{ groupId, items: groupItems }] : [];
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
  };
  return freezeLocalPreviewViewModel({ groups, summary });
}
