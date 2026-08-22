import {
  deepFreezeLocalPreviewValue,
  type LocalPreviewActualEntryV1,
  type LocalPreviewActualStateV1,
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
  beforeEnabled: boolean | null;
  afterEnabled: boolean | null;
  enabledChanged: boolean;
  hardPinned: boolean;
  hardExcluded: boolean;
  provenance: LocalPreviewPackageProvenanceV1 | null;
  replacementFromId?: string | null;
  replacementToId?: string | null;
  replacementFromCustom?: boolean;
  entries: readonly LocalPreviewEntryDiffV1[];
}>;

export type LocalPreviewDiffV1 = Readonly<{
  nodes: readonly LocalPreviewNodeDiffV1[];
  summary: Readonly<{
    addedNodes: number;
    removedNodes: number;
    versionChangedNodes: number;
    enabledChangedNodes: number;
    changedEntries: number;
  }>;
}>;

type ComparableEntry = Readonly<{
  entryId: string;
  kind: string;
  enabled: boolean | null;
  defaultEnabled: boolean | null;
  implementationPeerEntryId: string | null;
  bindingStatus: LocalPreviewActualEntryV1['bindingStatus'] | null;
}>;

type ComparableNode = Readonly<{
  kind: 'component' | 'package';
  id: string;
  version: string | null;
  enabled: boolean | null;
  entries: readonly ComparableEntry[];
  provenance: LocalPreviewPackageProvenanceV1 | null;
  implementation: Readonly<{
    sourceComponentId: string;
    generatedComponentId: string;
    role: 'source' | 'generated';
    observation:
      | Readonly<{ kind: 'reviewed'; componentId: string }>
      | Readonly<{ kind: 'custom' | 'unavailable' }>;
    targetComponentId: string | null;
  }> | null;
}>;

function compareBinaryText(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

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
    bindingStatus: entry.bindingStatus,
  };
}

function proposedEntry(entry: LocalPreviewProposedEntryV1): ComparableEntry {
  return {
    entryId: entry.entryId,
    kind: entry.kind,
    enabled: entry.enabled,
    defaultEnabled: entry.defaultEnabled,
    implementationPeerEntryId: entry.implementationPeerEntryId ?? null,
    bindingStatus: null,
  };
}

function actualNodes(actual: LocalPreviewActualStateV1 | null): readonly ComparableNode[] {
  if (!actual) return [];
  return [
    ...actual.components.map((component): ComparableNode => ({
      kind: 'component',
      id: component.id,
      version: component.version,
      enabled: component.enabled,
      entries: component.entries.map(actualEntry),
      provenance: null,
      implementation: component.implementation === null
        || component.implementation === undefined
        ? null
        : {
            ...component.implementation,
            targetComponentId:
              component.implementation.observation.kind === 'reviewed'
                ? component.implementation.observation.componentId
                : null,
          },
    })),
    ...actual.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.selectedRelease?.version ?? null,
      enabled: pkg.enabled,
      entries: pkg.entries.map(actualEntry),
      provenance: 'actual',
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
      enabled: component.enabled,
      entries: component.entries.map(proposedEntry),
      provenance: null,
      implementation: component.implementation ?? null,
    })),
    ...state.packages.map((pkg): ComparableNode => ({
      kind: 'package',
      id: pkg.id,
      version: pkg.version,
      enabled: pkg.enabled,
      entries: pkg.entries.map(proposedEntry),
      provenance: pkg.provenance,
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
  const ids = [...new Set([...before.keys(), ...after.keys()])].sort(compareBinaryText);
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

function replacementEntryDiff(
  beforeNode: ComparableNode | undefined,
  afterNode: ComparableNode,
): readonly LocalPreviewEntryDiffV1[] {
  const beforeEntries = new Map((beforeNode?.entries ?? []).map((entry) => (
    [entry.entryId, entry] as const
  )));
  return Object.freeze([...afterNode.entries]
    .sort((left, right) => compareBinaryText(left.entryId, right.entryId))
    .map((afterEntry): LocalPreviewEntryDiffV1 => {
      const beforeEntry = beforeEntries.get(afterEntry.entryId)
        ?? (afterEntry.implementationPeerEntryId === null
          ? undefined
          : beforeEntries.get(afterEntry.implementationPeerEntryId));
      const contentUnchanged = beforeEntry?.entryId === afterEntry.entryId
        && beforeEntry.bindingStatus === 'exact';
      return Object.freeze({
        entryId: afterEntry.entryId,
        beforeEntryId: beforeEntry?.entryId ?? null,
        kind: afterEntry.kind,
        change: contentUnchanged
          ? beforeEntry.enabled === afterEntry.enabled
            ? 'unchanged' as const
            : 'enabled-changed' as const
          : 'content-changed' as const,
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
    .sort(compareBinaryText);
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
    const beforeGroupKey = implementationGroupKey(beforeNode?.implementation ?? null);
    const afterGroupKey = implementationGroupKey(afterNode?.implementation ?? null);
    const replacementFrom = afterNode?.implementation?.targetComponentId === afterNode?.id
      && beforeNode?.implementation?.targetComponentId !== beforeNode?.id
      && afterGroupKey !== null
      ? [...before.values()].find((candidate) => (
          candidate.kind === 'component'
          && implementationGroupKey(candidate.implementation) === afterGroupKey
          && candidate.implementation?.targetComponentId === candidate.id
        ))
      : undefined;
    const replacementTo = beforeNode?.implementation?.targetComponentId === beforeNode?.id
      && afterNode?.implementation?.targetComponentId !== afterNode?.id
      && beforeGroupKey !== null
      ? [...after.values()].find((candidate) => (
          candidate.kind === 'component'
          && implementationGroupKey(candidate.implementation) === beforeGroupKey
          && candidate.implementation?.targetComponentId === candidate.id
        ))
      : undefined;
    const replacementFromCustom = beforeNode?.implementation?.observation.kind === 'custom'
      && afterNode?.implementation?.targetComponentId === afterNode?.id;
    const customObservationOwnerId =
      beforeNode?.implementation?.observation.kind === 'custom'
        ? afterNode?.implementation?.targetComponentId
          ?? beforeNode.implementation.sourceComponentId
        : null;
    const suppressVirtualPeerDiff = customObservationOwnerId !== null
      && id !== customObservationOwnerId;
    const entries = replacementFrom !== undefined || replacementFromCustom
      ? replacementEntryDiff(replacementFrom ?? beforeNode, afterNode!)
      : entryDiff(beforeNode?.entries ?? [], afterNode?.entries ?? []);
    return Object.freeze({
      kind,
      id,
      change,
      beforeVersion: beforeNode?.version ?? null,
      afterVersion: afterNode?.version ?? null,
      beforeEnabled: beforeNode?.enabled ?? null,
      afterEnabled: afterNode?.enabled ?? null,
      enabledChanged: !suppressVirtualPeerDiff
        && beforeNode !== undefined
        && afterNode !== undefined
        && beforeNode.enabled !== afterNode.enabled,
      hardPinned: kind === 'package' && pins.has(id),
      hardExcluded: kind === 'package' && exclusions.has(id),
      provenance: kind === 'package' ? afterNode?.provenance ?? null : null,
      replacementFromId: replacementFrom?.id ?? null,
      replacementToId: replacementTo?.id ?? null,
      replacementFromCustom,
      entries: suppressVirtualPeerDiff
        ? entries.map((entry) => Object.freeze({
            ...entry,
            change: 'unchanged' as const,
          }))
        : entries,
    });
  }));

  const result: LocalPreviewDiffV1 = {
    nodes,
    summary: {
      addedNodes: nodes.filter(({ change }) => change === 'added').length,
      removedNodes: nodes.filter(({ change }) => change === 'removed').length,
      versionChangedNodes: nodes.filter(({ change }) => change === 'version-changed').length,
      enabledChangedNodes: nodes.filter(({ enabledChanged }) => enabledChanged).length,
      changedEntries: nodes.reduce((count, node) => count + node.entries.filter(
        ({ change }) => change !== 'unchanged',
      ).length, 0),
    },
  };
  return deepFreezeLocalPreviewValue(result) as LocalPreviewDiffV1;
}
