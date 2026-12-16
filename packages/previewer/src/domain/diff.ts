import { compareUtf16CodeUnits } from '@daoyuan/schema/text';

import {
  deepFreezeLocalPreviewValue,
  localPreviewRuntimeStatusV1,
  type LocalPreviewActualEntryV1,
  type LocalPreviewActualStateV1,
  type LocalPreviewRuntimeStatusV1,
} from './actual-state';
import type {
  LocalPreviewPackageProvenanceV1,
  LocalPreviewProposalStateV1,
  LocalPreviewProposedEntryV1,
} from './proposal';

export type LocalPreviewEntryDiffV1 = Readonly<{
  entryId: string;
  beforeEntryId?: string | null;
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
  kind: 'component' | 'package';
  id: string;
  change: 'unchanged' | 'added' | 'removed' | 'version-changed';
  beforeVersion: string | null;
  afterVersion: string | null;
  beforeRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  afterRuntimeStatus: LocalPreviewRuntimeStatusV1 | null;
  runtimeStatusChanged: boolean;
  beforeInstallationOwnership: 'manual' | 'automatic' | null;
  afterInstallationOwnership: 'manual' | 'automatic' | null;
  installationOwnershipChanged: boolean;
  hardPinned: boolean;
  hardExcluded: boolean;
  provenance: LocalPreviewPackageProvenanceV1 | null;
  replacementFromId?: string | null;
  replacementToId?: string | null;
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
  implementationPeerEntryId: string | null;
}>;

type ComparableNode = Readonly<{
  kind: 'component' | 'package';
  id: string;
  version: string | null;
  runtimeStatus: LocalPreviewRuntimeStatusV1;
  entries: readonly ComparableEntry[];
  provenance: LocalPreviewPackageProvenanceV1 | null;
  installationOwnership: 'manual' | 'automatic' | null;
  implementation: Readonly<{
    sourceComponentId: string;
    generatedComponentId: string;
    role: 'source' | 'generated';
    observation:
      | Readonly<{
        kind: 'reviewed' | 'custom';
        componentId: string;
      }>
      | Readonly<{ kind: 'unavailable' }>;
  }> | null;
}>;

function nodeKey(node: Pick<ComparableNode, 'kind' | 'id'>): string {
  return `${node.kind}\u0000${node.id}`;
}

function actualEntry(entry: LocalPreviewActualEntryV1): ComparableEntry {
  return {
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
  };
}

function proposedEntry(entry: LocalPreviewProposedEntryV1): ComparableEntry {
  return {
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
  };
}

function actualNodes(actual: LocalPreviewActualStateV1 | null): readonly ComparableNode[] {
  if (!actual) return [];
  return [
    ...actual.components.map((component): ComparableNode => ({
      kind: 'component',
      id: component.id,
      version: component.version,
      runtimeStatus: localPreviewRuntimeStatusV1(component.entries),
      entries: component.entries.map(actualEntry),
      provenance: null,
      installationOwnership: null,
      implementation: component.implementation ?? null,
    })),
    ...actual.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      entries: pkg.entries.map(actualEntry),
      provenance: 'actual',
      installationOwnership: pkg.installationOwnership,
      implementation: null,
    })),
  ];
}

function proposedNodes(state: LocalPreviewProposalStateV1): readonly ComparableNode[] {
  return [
    ...state.components.map((component): ComparableNode => ({
      kind: 'component',
      id: component.id,
      version: component.version,
      runtimeStatus: localPreviewRuntimeStatusV1(component.entries),
      entries: component.entries.map(proposedEntry),
      provenance: null,
      installationOwnership: null,
      implementation: component.implementation ?? null,
    })),
    ...state.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.version,
      runtimeStatus: localPreviewRuntimeStatusV1(pkg.entries),
      entries: pkg.entries.map(proposedEntry),
      provenance: pkg.provenance,
      installationOwnership: pkg.installationOwnership,
      implementation: null,
    })),
  ];
}

function entryDiff(
  beforeEntries: readonly ComparableEntry[],
  afterEntries: readonly ComparableEntry[],
): readonly LocalPreviewEntryDiffV1[] {
  const before = new Map(beforeEntries.map((entry) => [entry.entryId, entry] as const));
  const after = new Map(afterEntries.map((entry) => [entry.entryId, entry] as const));
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort(compareUtf16CodeUnits);
  return Object.freeze(ids.map((entryId): LocalPreviewEntryDiffV1 => {
    const beforeEntry = before.get(entryId);
    const afterEntry = after.get(entryId);
    const change = !beforeEntry
      ? 'added' as const
      : !afterEntry
        ? 'removed' as const
        : beforeEntry.enabled !== afterEntry.enabled
          ? 'enabled-changed' as const
          : 'unchanged' as const;
    return Object.freeze({
      entryId,
      beforeEntryId: beforeEntry?.entryId ?? null,
      kind: afterEntry?.kind ?? beforeEntry?.kind ?? 'unknown',
      change,
      beforeEnabled: beforeEntry?.enabled ?? null,
      afterEnabled: afterEntry?.enabled ?? null,
      beforeDefaultEnabled: beforeEntry?.defaultEnabled ?? null,
      afterDefaultEnabled: afterEntry?.defaultEnabled ?? null,
    });
  }));
}

function implementationGroupKey(
  implementation: ComparableNode['implementation'],
): string | null {
  return implementation === null
    ? null
    : `${implementation.sourceComponentId}\u0000${implementation.generatedComponentId}`;
}

/** The first component of each implementation group, in map order. */
function componentsByImplementationGroup(
  nodes: ReadonlyMap<string, ComparableNode>,
): ReadonlyMap<string, ComparableNode> {
  const byGroup = new Map<string, ComparableNode>();
  for (const node of nodes.values()) {
    if (node.kind !== 'component') continue;
    const key = implementationGroupKey(node.implementation);
    if (key !== null && !byGroup.has(key)) byGroup.set(key, node);
  }
  return byGroup;
}

function replacementEntryDiff(
  beforeNode: ComparableNode | undefined,
  afterNode: ComparableNode,
): readonly LocalPreviewEntryDiffV1[] {
  const beforeEntries = new Map((beforeNode?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  return Object.freeze([...afterNode.entries]
    .sort((left, right) => compareUtf16CodeUnits(left.entryId, right.entryId))
    .map((afterEntry): LocalPreviewEntryDiffV1 => {
      const beforeEntry = beforeEntries.get(afterEntry.entryId)
        ?? (afterEntry.implementationPeerEntryId === null
          ? undefined
          : beforeEntries.get(afterEntry.implementationPeerEntryId));
      return Object.freeze({
        entryId: afterEntry.entryId,
        beforeEntryId: beforeEntry?.entryId ?? null,
        kind: afterEntry.kind,
        change: 'content-changed',
        beforeEnabled: beforeEntry?.enabled ?? null,
        afterEnabled: afterEntry.enabled,
        beforeDefaultEnabled: beforeEntry?.defaultEnabled ?? null,
        afterDefaultEnabled: afterEntry.defaultEnabled,
      });
    }));
}

/** Creates the one deterministic actual-to-proposed diff used by graph and detail UI. */
export function createLocalPreviewDiffV1(
  state: LocalPreviewProposalStateV1,
): LocalPreviewDiffV1 {
  const before = new Map(actualNodes(state.actual).map((node) => [nodeKey(node), node] as const));
  const after = new Map(proposedNodes(state).map((node) => [nodeKey(node), node] as const));
  const pins = new Set(state.hardPins.map(({ packageId }) => packageId));
  const exclusions = new Set(state.hardExclusions);
  const keys = [...new Set([...before.keys(), ...after.keys()])]
    .sort(compareUtf16CodeUnits);
  const beforeByGroup = componentsByImplementationGroup(before);
  const afterByGroup = componentsByImplementationGroup(after);
  const nodes = Object.freeze(keys.map((key): LocalPreviewNodeDiffV1 => {
    const beforeNode = before.get(key);
    const afterNode = after.get(key);
    const change = !beforeNode
      ? 'added' as const
      : !afterNode
        ? 'removed' as const
        : beforeNode.version !== afterNode.version
          ? 'version-changed' as const
          : 'unchanged' as const;
    const kind = afterNode?.kind ?? beforeNode?.kind;
    const id = afterNode?.id ?? beforeNode?.id;
    if (!kind || !id) throw new TypeError('Local preview diff node invariant failed');
    const hardPinned = kind === 'package' && pins.has(id);
    const beforeGroupKey = implementationGroupKey(beforeNode?.implementation ?? null);
    const afterGroupKey = implementationGroupKey(afterNode?.implementation ?? null);
    const replacementFrom = beforeNode === undefined
      && afterGroupKey !== null
      ? beforeByGroup.get(afterGroupKey)
      : undefined;
    const replacementTo = afterNode === undefined
      && beforeGroupKey !== null
      ? afterByGroup.get(beforeGroupKey)
      : undefined;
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
      // A pin is a direct install while it lasts. Keep the solver's origin intact for unpin.
      provenance: hardPinned && change === 'added' ? 'user' : afterNode?.provenance ?? null,
      replacementFromId: replacementFrom?.id ?? null,
      replacementToId: replacementTo?.id ?? null,
      entries: replacementFrom !== undefined
        ? replacementEntryDiff(replacementFrom ?? beforeNode, afterNode!)
        : entryDiff(beforeNode?.entries ?? [], afterNode?.entries ?? []),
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
