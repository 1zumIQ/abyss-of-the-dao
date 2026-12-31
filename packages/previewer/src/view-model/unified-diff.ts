import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { LocalPreviewGraphViewModelV1, LocalPreviewUnifiedDiffViewModelV1 } from './projection-schema';
import type {
  LocalPreviewDiffV1,
  LocalPreviewEntryDiffV1,
} from '@daoyuan/previewer/domain';
import type { LocalPreviewPackageContentInventoryV1 } from '@daoyuan/previewer/domain/package-release-content';
import { type VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';
import type { LocalPreviewProposalStateV1, LocalPreviewProposedEntryV1 } from '@daoyuan/previewer/domain/proposal';

import { contentChangedEntries, graphStateIndex, nodeChange } from './graph';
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

type LocalPreviewUnifiedDiffViewModelInputV1 = Readonly<{
  state: LocalPreviewProposalStateV1;
  diff: LocalPreviewDiffV1;
  graph?: LocalPreviewGraphViewModelV1 | null;
  registryIndex?: VerifiedPinnedRegistryIndexV1 | null;
  packageContent?: ReadonlyMap<string, LocalPreviewPackageContentInventoryV1>;
}>;

function entryGroups(
  entries: readonly LocalPreviewEntryDiffV1[],
  contentChanged: LocalPreviewPackageContentInventoryV1['entries'],
  proposedEntries: readonly LocalPreviewProposedEntryV1[],
): readonly LocalPreviewUnifiedEntryDiffGroupV1[] {
  const contentChanges = new Map(contentChanged.map((entry) => [entry.entryId, entry] as const));
  const changed = entries.filter((entry): entry is LocalPreviewEntryDiffV1 & Readonly<{
    change: LocalPreviewUnifiedEntryDiffGroupIdV1;
  }> => entry.change !== 'unchanged');
  const changedByEntryId = new Map(changed.map((entry) => (
    [entry.entryId, entry] as const
  )));
  const proposed = contentChanges.size > 0 ? workshopEntriesById(proposedEntries) : null;
  for (const content of contentChanges.values()) {
    if (changedByEntryId.has(content.entryId)) continue;
    changedByEntryId.set(content.entryId, {
      entryId: content.entryId,
      kind: content.kind,
      change: 'enabled-changed',
      beforeEnabled: content.actualEnabled,
      // An entry the proposal drops keeps the switch it was captured with.
      afterEnabled: proposed?.get(content.entryId)?.enabled ?? content.actualEnabled,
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
          contentChangedFromInstalled,
        };
      });
    return items.length > 0 ? [{ groupId, items }] : [];
  });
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
    const contentChanged = contentChangedEntries(node, input.packageContent);
    const groupId = nodeChange(node, contentChanged.length > 0);
    if (groupId === 'preserved') return [];
    const nodeId = localPreviewViewModelNodeId(node.kind, node.id);
    const label = labelByNodeId.get(nodeId) ?? localPreviewViewModelNodeLabel(
      node.kind,
      node.id,
      node.afterVersion ?? node.beforeVersion,
      input.registryIndex,
    );
    const groups = entryGroups(
      node.entries,
      contentChanged,
      graphStateIndex(input.state).proposedPackages.get(node.id)?.entries ?? [],
    );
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
      hardPinned: node.hardPinned,
      hardExcluded: node.hardExcluded,
      provenance: node.provenance,
      entryGroups: groups,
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
  const summary = {
    hasChanges: items.length > 0,
    changedNodes: items.length,
    changedEntries,
  };
  return freezeLocalPreviewViewModel({ groups, summary });
}
