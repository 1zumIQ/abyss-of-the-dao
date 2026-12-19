import { injectionId } from '@daoyuan/content/workshop-identity';
import type { WorkshopTavernInstallationOwnership } from '@daoyuan/domain/tavern';
import { workshopEntriesById } from '@daoyuan/domain/entry-content/facts';
import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  deepFreezeLocalPreviewValue,
  localPreviewRuntimeStatusV1,
  localPreviewEntryTarget,
  type LocalPreviewActualStateV1,
  type LocalPreviewRuntimeStatusV1,
} from './actual-state';
import type {
  LocalPreviewPackageProvenanceV1,
  LocalPreviewProposalStateV1,
} from './proposal';
import {
  localPreviewReplacementTargetKey,
  type LocalPreviewReplacementPreview,
} from './replacements';

export type LocalPreviewEntryDiffV1 = Readonly<{
  entryId: string;
  kind: string;
  change:
    | 'unchanged'
    | 'added'
    | 'removed'
    | 'enabled-changed'
    | 'content-changed';
  beforeEnabled: boolean | null;
  afterEnabled: boolean | null;
  beforeDefaultEnabled: boolean | null;
  afterDefaultEnabled: boolean | null;
}>;

export type LocalPreviewNodeDiffV1 = Readonly<{
  kind: 'core' | 'package';
  id: string;
  change: 'unchanged' | 'added' | 'removed' | 'version-changed';
  beforeVersion: string | null;
  afterVersion: string | null;
  beforeRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  afterRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  runtimeStatusChanged: boolean;
  beforeInstallationOwnership: WorkshopTavernInstallationOwnership | null;
  afterInstallationOwnership: WorkshopTavernInstallationOwnership | null;
  installationOwnershipChanged: boolean;
  hardPinned: boolean;
  hardExcluded: boolean;
  provenance: LocalPreviewPackageProvenanceV1 | null;
  entries: readonly LocalPreviewEntryDiffV1[];
}>;

export type LocalPreviewDiffV1 = Readonly<{
  nodes: readonly LocalPreviewNodeDiffV1[];
  summary: Readonly<{
    addedNodes: number;
    removedNodes: number;
    versionChangedNodes: number;
    runtimeStatusChangedNodes: number;
    installationOwnershipChangedNodes: number;
    changedEntries: number;
  }>;
}>;

type ComparableEntry = Readonly<{
  entryId: string;
  kind: string;
  enabled: boolean | null;
  defaultEnabled: boolean | null;
}>;

type ComparableNode = Readonly<{
  kind: 'core' | 'package';
  id: string;
  version: string | null;
  runtimeStatus: LocalPreviewRuntimeStatusV1;
  entries: readonly ComparableEntry[];
  provenance: LocalPreviewPackageProvenanceV1 | null;
  installationOwnership: WorkshopTavernInstallationOwnership | null;
}>;

function nodeKey(node: Pick<ComparableNode, 'kind' | 'id'>): string {
  return `${node.kind}\u0000${node.id}`;
}

function actualNodes(actual: LocalPreviewActualStateV1 | null): readonly ComparableNode[] {
  if (!actual) return [];
  return [
    ...(actual.core === null ? [] : [{
      kind: 'core' as const,
      id: actual.core.id,
      version: actual.core.version,
      runtimeStatus: localPreviewRuntimeStatusV1(actual.core.entries),
      entries: actual.core.entries,
      provenance: null,
      installationOwnership: null,
    }]),
    ...actual.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      entries: pkg.entries,
      provenance: 'actual',
      installationOwnership: pkg.installationOwnership,
    })),
  ];
}

function proposedNodes(state: LocalPreviewProposalStateV1): readonly ComparableNode[] {
  return [
    ...(state.core === null ? [] : [{
      kind: 'core' as const,
      id: state.core.id,
      version: state.core.version,
      runtimeStatus: localPreviewRuntimeStatusV1(state.core.entries),
      entries: state.core.entries,
      provenance: null,
      installationOwnership: null,
    }]),
    ...state.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.version,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      entries: pkg.entries,
      provenance: pkg.provenance,
      installationOwnership: pkg.installationOwnership,
    })),
  ];
}

type ReplacementChanges = Pick<LocalPreviewReplacementPreview, 'comparisons' | 'restores'>;

function entryDiff(
  core: LocalPreviewActualStateV1['core'] | undefined,
  ownerId: string,
  beforeEntries: readonly ComparableEntry[],
  afterEntries: readonly ComparableEntry[],
  replacements: ReplacementChanges | null,
): readonly LocalPreviewEntryDiffV1[] {
  const before = workshopEntriesById(beforeEntries);
  const after = workshopEntriesById(afterEntries);
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort(compareUtf16CodeUnits);
  return Object.freeze(ids.map((entryId): LocalPreviewEntryDiffV1 => {
    const beforeEntry = before.get(entryId);
    const afterEntry = after.get(entryId);
    // An in-place replacement changes the expected content of an entry that
    // stays where it is: the same physical entry, owner and switch.
    let contentChanged = false;
    if (replacements?.comparisons.size) {
      const key = localPreviewReplacementTargetKey(localPreviewEntryTarget(core, ownerId, entryId));
      contentChanged = replacements.restores.has(key) || replacements.comparisons.get(key)?.contentChanged === true;
    }
    const change = !beforeEntry
      ? 'added' as const
      : !afterEntry
        ? 'removed' as const
        : contentChanged
          ? 'content-changed' as const
          : beforeEntry.enabled !== afterEntry.enabled
            ? 'enabled-changed' as const
            : 'unchanged' as const;
    return Object.freeze({
      entryId,
      kind: afterEntry?.kind ?? beforeEntry?.kind ?? 'unknown',
      change,
      beforeEnabled: beforeEntry?.enabled ?? null,
      afterEnabled: afterEntry?.enabled ?? null,
      beforeDefaultEnabled: beforeEntry?.defaultEnabled ?? null,
      afterDefaultEnabled: afterEntry?.defaultEnabled ?? null,
    });
  }));
}

/**
 * Creates the one deterministic actual-to-proposed diff used by graph and
 * detail UI. `replacements` are the in-place replacement analyses of the
 * installed and proposed configurations. Either a change of expected content
 * or an explicit restore changes the body without changing the entry ID.
 */
export function createLocalPreviewDiffV1(
  state: LocalPreviewProposalStateV1,
  replacements: ReplacementChanges | null = null,
): LocalPreviewDiffV1 {
  const before = new Map(actualNodes(state.actual).map((node) => [nodeKey(node), node] as const));
  const after = new Map(proposedNodes(state).map((node) => [nodeKey(node), node] as const));
  const pins = new Set(state.hardPins.map(({ packageId }) => packageId));
  const exclusions = new Set(state.hardExclusions);
  const converting = state.actual?.packages.some(pkg => pkg.id === injectionId && pkg.selectedRelease?.artifactSha256)
    && state.core?.installedBuiltinDlcs?.includes(injectionId);
  const keys = [...new Set([...before.keys(), ...after.keys()])]
    .sort(compareUtf16CodeUnits);
  const nodes = Object.freeze(keys.map((key): LocalPreviewNodeDiffV1 => {
    const beforeNode = before.get(key);
    const afterNode = after.get(key);
    const change = !beforeNode
      ? 'added' as const
      : !afterNode
        ? 'removed' as const
        : beforeNode.version !== afterNode.version || (converting && beforeNode.id === injectionId)
          ? 'version-changed' as const
          : 'unchanged' as const;
    const kind = afterNode?.kind ?? beforeNode?.kind;
    const id = afterNode?.id ?? beforeNode?.id;
    if (!kind || !id) throw new TypeError('Local preview diff node invariant failed');
    const hardPinned = kind === 'package' && pins.has(id);
    return Object.freeze({
      kind,
      id,
      change,
      beforeVersion: beforeNode?.version ?? null,
      afterVersion: afterNode?.version ?? null,
      beforeRuntimeStatus: beforeNode?.runtimeStatus ?? null,
      afterRuntimeStatus: afterNode?.runtimeStatus ?? null,
      runtimeStatusChanged: beforeNode !== undefined
        && afterNode !== undefined
        && beforeNode.runtimeStatus !== afterNode.runtimeStatus,
      beforeInstallationOwnership: beforeNode?.installationOwnership ?? null,
      afterInstallationOwnership: afterNode?.installationOwnership ?? null,
      installationOwnershipChanged: beforeNode !== undefined
        && afterNode !== undefined
        && beforeNode.installationOwnership !== afterNode.installationOwnership,
      hardPinned,
      hardExcluded: kind === 'package' && exclusions.has(id),
      provenance: afterNode?.provenance ?? null,
      entries: entryDiff(state.actual?.core, id, beforeNode?.entries ?? [], afterNode?.entries ?? [], replacements),
    });
  }));

  const summary = {
    addedNodes: 0,
    removedNodes: 0,
    versionChangedNodes: 0,
    runtimeStatusChangedNodes: 0,
    installationOwnershipChangedNodes: 0,
    changedEntries: 0,
  };
  for (const node of nodes) {
    if (node.change === 'added') summary.addedNodes += 1;
    else if (node.change === 'removed') summary.removedNodes += 1;
    else if (node.change === 'version-changed') summary.versionChangedNodes += 1;
    if (node.runtimeStatusChanged) summary.runtimeStatusChangedNodes += 1;
    if (node.installationOwnershipChanged) summary.installationOwnershipChangedNodes += 1;
    for (const { change } of node.entries) {
      if (change !== 'unchanged') summary.changedEntries += 1;
    }
  }
  const result: LocalPreviewDiffV1 = { nodes, summary };
  return deepFreezeLocalPreviewValue(result) as LocalPreviewDiffV1;
}
