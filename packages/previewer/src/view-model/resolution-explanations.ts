import type { LocalPreviewResolutionReasonV1 } from '@daoyuan/previewer/domain/resolution-reason';
import type { VerifiedPinnedRegistryIndexV1 } from '@daoyuan/previewer/domain/pinned-registry';

import {
  localPreviewResolutionExplanationFactMaxLengthV1,
  localPreviewResolutionExplanationListLimitV1,
  localPreviewResolutionExplanationNameMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';
import {
  localPreviewViewModelNodeLabel,
  localPreviewViewModelRelationTargetKind,
  type LocalPreviewViewModelNodeLabelV1,
} from './shared';

type LocalPreviewResolutionExplanationsInputV1 = Readonly<{
  reasons: readonly LocalPreviewResolutionReasonV1[];
  hardPins: readonly Readonly<{ packageId: string; version: string }>[];
  hardExclusions: readonly string[];
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
}>;

/** A bounded list of facts; `total` counts every fact, including those not listed. */
export type LocalPreviewResolutionExplanationListV1 = Readonly<{
  items: readonly string[];
  total: number;
}>;

export type LocalPreviewResolutionExplanationNodeV1 = LocalPreviewViewModelNodeLabelV1;

/**
 * One external constraint fact from the resolver, free of wording: the UI
 * chooses the sentence from the kind and these facts in the active locale.
 */
export type LocalPreviewResolutionExplanationV1 =
  | Readonly<{
      kind: 'locked';
      node: LocalPreviewResolutionExplanationNodeV1;
      /** Null when the locked version is currently unavailable. */
      version: string | null;
    }>
  | Readonly<{
      kind: 'required';
      node: LocalPreviewResolutionExplanationNodeV1;
      versions: LocalPreviewResolutionExplanationListV1;
    }>
  | Readonly<{
      kind: 'dependency';
      source: LocalPreviewResolutionExplanationNodeV1;
      sourceVersions: LocalPreviewResolutionExplanationListV1;
      target: LocalPreviewResolutionExplanationNodeV1;
      ranges: LocalPreviewResolutionExplanationListV1;
      targetRemoved: boolean;
      /** Target versions that match the ranges alone, ignoring other selections. */
      matchingVersions: LocalPreviewResolutionExplanationListV1;
    }>
  | Readonly<{
      kind: 'conflict';
      source: LocalPreviewResolutionExplanationNodeV1;
      sourceVersion: string;
      target: LocalPreviewResolutionExplanationNodeV1;
      targetVersions: LocalPreviewResolutionExplanationListV1;
      range: string;
    }>
  | Readonly<{
      kind: 'no-versions';
      node: LocalPreviewResolutionExplanationNodeV1;
      lockedVersion: string | null;
      removed: boolean;
    }>
  | Readonly<{
      kind: 'cycle';
      nodes: readonly LocalPreviewResolutionExplanationNodeV1[];
      total: number;
    }>
  /** A historical release that conflicts with card components was no candidate. */
  | Readonly<{
      kind: 'ineligible';
      node: LocalPreviewResolutionExplanationNodeV1;
      version: string;
      components: LocalPreviewResolutionExplanationListV1;
    }>
  | Readonly<{ kind: 'hidden'; count: number }>;

function compactText(value: string, maximum: number): string {
  if (maximum <= 0) return '';
  if (value.length <= maximum) return value;
  const prefixMaximum = Math.max(0, maximum - 1);
  let prefixEnd = prefixMaximum;
  if (
    prefixEnd > 0
    && value.charCodeAt(prefixEnd - 1) >= 0xD800
    && value.charCodeAt(prefixEnd - 1) <= 0xDBFF
  ) {
    prefixEnd -= 1;
  }
  return `${value.slice(0, prefixEnd)}…`;
}

function compactFact(value: string): string {
  return compactText(value, localPreviewResolutionExplanationFactMaxLengthV1);
}

function nodeLabel(
  nodeId: string,
  versions: readonly string[],
  hardPinVersion: string | undefined,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): LocalPreviewResolutionExplanationNodeV1 {
  const label = localPreviewViewModelNodeLabel(
    localPreviewViewModelRelationTargetKind(nodeId),
    nodeId,
    hardPinVersion ?? versions[0] ?? null,
    registryIndex,
  );
  return label.kind === 'named'
    ? {
        kind: 'named',
        name: compactText(label.name, localPreviewResolutionExplanationNameMaxLengthV1),
      }
    : label;
}

function factList(values: readonly string[]): LocalPreviewResolutionExplanationListV1 {
  return {
    items: values
      .slice(0, localPreviewResolutionExplanationListLimitV1)
      .map(compactFact),
    total: values.length,
  };
}

function explanationForReason(
  reason: LocalPreviewResolutionReasonV1,
  input: LocalPreviewResolutionExplanationsInputV1,
  excludedNodeIds: ReadonlySet<string>,
  hardPinVersions: ReadonlyMap<string, string>,
): LocalPreviewResolutionExplanationV1 {
  const node = (nodeId: string, reasonVersions: readonly string[]) => (
    nodeLabel(nodeId, reasonVersions, hardPinVersions.get(nodeId), input.registryIndex)
  );
  if (reason.kind === 'presence') {
    if (reason.requirement === 'hard-pin') {
      const version = hardPinVersions.get(reason.nodeId) ?? reason.allowedVersions[0];
      return {
        kind: 'locked',
        node: node(reason.nodeId, reason.allowedVersions),
        version: version === undefined ? null : compactFact(version),
      };
    }
    return {
      kind: 'required',
      node: node(reason.nodeId, reason.allowedVersions),
      versions: factList(reason.allowedVersions),
    };
  }
  if (reason.kind === 'dependency') {
    return {
      kind: 'dependency',
      source: node(reason.sourceNodeId, reason.sourceVersions),
      sourceVersions: factList(reason.sourceVersions),
      target: node(reason.targetNodeId, reason.allowedVersions),
      ranges: factList(reason.ranges),
      targetRemoved: excludedNodeIds.has(reason.targetNodeId),
      matchingVersions: factList(reason.allowedVersions),
    };
  }
  if (reason.kind === 'conflict') {
    return {
      kind: 'conflict',
      source: node(reason.sourceNodeId, [reason.sourceVersion]),
      sourceVersion: compactFact(reason.sourceVersion),
      target: node(reason.targetNodeId, reason.targetVersions),
      targetVersions: factList(reason.targetVersions),
      range: compactFact(reason.range),
    };
  }
  if (reason.kind === 'no-versions') {
    const lockedVersion = hardPinVersions.get(reason.nodeId);
    return {
      kind: 'no-versions',
      node: node(reason.nodeId, reason.allowedVersions),
      lockedVersion: lockedVersion === undefined ? null : compactFact(lockedVersion),
      removed: excludedNodeIds.has(reason.nodeId),
    };
  }
  if (reason.kind === 'release-ineligible') {
    return {
      kind: 'ineligible',
      node: node(reason.nodeId, [reason.version]),
      version: compactFact(reason.version),
      // Component IDs are short stable identities: listed whole, never compacted.
      components: {
        items: reason.componentIds.slice(0, localPreviewResolutionExplanationListLimitV1),
        total: reason.componentIds.length,
      },
    };
  }
  return {
    kind: 'cycle',
    nodes: reason.nodeIds
      .slice(0, localPreviewResolutionExplanationListLimitV1)
      .map((nodeId) => node(nodeId, [])),
    total: reason.nodeIds.length,
  };
}

/**
 * Projects the resolver's existing external constraint facts for the bounded
 * diagnostic view. It deliberately does not invent a proof order or a minimal
 * unsatisfiable core.
 */
export function createLocalPreviewResolutionExplanationsV1(
  input: LocalPreviewResolutionExplanationsInputV1,
): readonly LocalPreviewResolutionExplanationV1[] {
  const excludedNodeIds = new Set(input.hardExclusions);
  const hardPinVersions = new Map(input.hardPins.map(({ packageId, version }) => (
    [packageId, version] as const
  )));
  const limit = localPreviewViewModelProfileV1.diagnosticExplanations;
  const visibleReasonLimit = input.reasons.length > limit ? limit - 1 : limit;
  const unique = new Map<string, LocalPreviewResolutionExplanationV1>();
  for (const reason of input.reasons.slice(0, visibleReasonLimit)) {
    const explanation = explanationForReason(
      reason,
      input,
      excludedNodeIds,
      hardPinVersions,
    );
    unique.set(JSON.stringify(explanation), explanation);
  }
  const explanations = [...unique.values()];
  if (
    explanations.length <= limit
    && explanations.length === input.reasons.length
  ) {
    return Object.freeze(explanations);
  }
  const visible = explanations.slice(0, limit - 1);
  return Object.freeze([
    ...visible,
    { kind: 'hidden' as const, count: input.reasons.length - visible.length },
  ]);
}
