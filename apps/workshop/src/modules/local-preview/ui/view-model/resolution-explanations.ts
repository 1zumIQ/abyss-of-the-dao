import type {
  LocalPreviewResolutionReasonV1,
  VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

import {
  localPreviewResolutionExplanationMaxLengthV1,
  localPreviewViewModelProfileV1,
} from './profile';
import { localPreviewViewModelAccessibleNodeTitle } from './shared';

const TITLE_MAX_LENGTH = 56;
const INLINE_FACT_MAX_LENGTH = 40;
const INLINE_LIST_LIMIT = 3;
const INLINE_LIST_MAX_LENGTH = 40;

export type LocalPreviewResolutionExplanationsInputV1 = Readonly<{
  reasons: readonly LocalPreviewResolutionReasonV1[];
  hardPins: readonly Readonly<{ packageId: string; version: string }>[];
  hardExclusions: readonly string[];
  componentExclusions: readonly string[];
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
}>;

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

function compactInlineFact(value: string): string {
  return compactText(value, INLINE_FACT_MAX_LENGTH);
}

function compactTitle(value: string): string {
  return compactText(value, TITLE_MAX_LENGTH);
}

function compactExplanation(prefix: string, conclusion: string): string {
  const suffix = /^[,;:.\s]/u.test(conclusion) ? conclusion : ` ${conclusion}`;
  const prefixMaximum = Math.max(
    0,
    localPreviewResolutionExplanationMaxLengthV1 - suffix.length,
  );
  return `${compactText(prefix, prefixMaximum)}${suffix}`;
}

function nodeKind(nodeId: string): 'package' | 'component' {
  return nodeId.startsWith('dlc:') || nodeId.startsWith('mod:')
    ? 'package'
    : 'component';
}

function nodeTitle(
  nodeId: string,
  versions: readonly string[],
  hardPinVersion: string | undefined,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): string {
  const exactVersion = hardPinVersion ?? versions[0] ?? null;
  return compactTitle(localPreviewViewModelAccessibleNodeTitle(
    nodeKind(nodeId),
    nodeId,
    exactVersion,
    registryIndex,
  ));
}

function quotedNode(
  nodeId: string,
  versions: readonly string[],
  hardPinVersion: string | undefined,
  registryIndex: VerifiedPinnedRegistryIndexV1 | null,
): string {
  return `“${nodeTitle(nodeId, versions, hardPinVersion, registryIndex)}”`;
}

function compactList(
  values: readonly string[],
  format: (value: string) => string = compactInlineFact,
): string {
  const visible = values.slice(0, INLINE_LIST_LIMIT).map(format);
  const suffix = values.length > INLINE_LIST_LIMIT
    ? `and ${values.length} other items`
    : '';
  return `${compactText(
    visible.join('、'),
    INLINE_LIST_MAX_LENGTH - suffix.length,
  )}${suffix}`;
}

function versions(values: readonly string[]): string {
  return compactList(values, (value) => `v${compactInlineFact(value)}`);
}

function ranges(values: readonly string[]): string {
  return compactList(values);
}

function versionSuffix(values: readonly string[]): string {
  const summary = versions(values);
  return summary.length === 0 ? '' : ` ${summary}`;
}

function explanationForReason(
  reason: LocalPreviewResolutionReasonV1,
  input: LocalPreviewResolutionExplanationsInputV1,
  excludedNodeIds: ReadonlySet<string>,
  hardPinVersions: ReadonlyMap<string, string>,
): string {
  const index = input.registryIndex;
  const quoteNode = (nodeId: string, reasonVersions: readonly string[]) => (
    quotedNode(
      nodeId,
      reasonVersions,
      hardPinVersions.get(nodeId),
      index,
    )
  );
  if (reason.kind === 'presence') {
    const hardPinVersion = hardPinVersions.get(reason.nodeId);
    const title = quoteNode(reason.nodeId, reason.allowedVersions);
    if (reason.requirement === 'hard-pin') {
      const pinnedVersion = hardPinVersion
        ?? reason.allowedVersions[0];
      return pinnedVersion
        ? compactExplanation(
            `${title} is locked to v${compactInlineFact(pinnedVersion)}`,
            "; the current plan must retain this version.",
          )
        : compactExplanation(`${title}'s locked version`, "is currently unavailable.");
    }
    const availableVersions = versions(reason.allowedVersions);
    return availableVersions.length > 0
      ? compactExplanation(
          title,
          `is required by the current plan; available versions: ${availableVersions}.`,
        )
      : compactExplanation(
          title,
          "is required by the current plan, but no versions are available.",
        );
  }
  if (reason.kind === 'dependency') {
    const source = quoteNode(reason.sourceNodeId, reason.sourceVersions);
    const target = quoteNode(reason.targetNodeId, reason.allowedVersions);
    const requirement = ranges(reason.ranges) || "Declared version range";
    const premise = `${source}${versionSuffix(reason.sourceVersions)} requires ${target} matching ${requirement}`;
    if (excludedNodeIds.has(reason.targetNodeId)) {
      return compactExplanation(premise, `, but ${target} is scheduled for removal.`);
    }
    const allowedVersions = versions(reason.allowedVersions);
    return allowedVersions.length === 0
      ? compactExplanation(premise, ", but no version can satisfy all current plan requirements.")
      : compactExplanation(
          premise,
          `; ${allowedVersions} matches, but cannot satisfy the other current selections.`,
        );
  }
  if (reason.kind === 'conflict') {
    const source = quoteNode(reason.sourceNodeId, [reason.sourceVersion]);
    const target = quoteNode(reason.targetNodeId, reason.targetVersions);
    const targetVersions = versionSuffix(reason.targetVersions);
    return compactExplanation(
      `${source} v${compactInlineFact(reason.sourceVersion)} conflicts with ${target}${targetVersions} (range ${compactInlineFact(reason.range)})`,
      "; they cannot both be retained.",
    );
  }
  if (reason.kind === 'no-versions') {
    const pinnedVersion = hardPinVersions.get(reason.nodeId);
    const title = quoteNode(reason.nodeId, reason.allowedVersions);
    if (pinnedVersion) {
      return compactExplanation(
        `${title}'s locked v${compactInlineFact(pinnedVersion)}`,
        "is unavailable under the current dependency requirements.",
      );
    }
    return excludedNodeIds.has(reason.nodeId)
      ? compactExplanation(title, "is scheduled for removal, so the current plan will not select a version for it.")
      : compactExplanation(title, "has no available version under the current locks, removals, and version requirements.");
  }
  const cycleNodes = reason.nodeIds.slice(0, INLINE_LIST_LIMIT).map((nodeId) => (
    quoteNode(nodeId, [])
  )).join('、');
  const cycleSuffix = reason.nodeIds.length > INLINE_LIST_LIMIT
    ? `and ${reason.nodeIds.length} other items`
    : '';
  return compactExplanation(`${cycleNodes}${cycleSuffix}`, "forms a dependency cycle.");
}

/**
 * Formats the resolver's existing external constraint facts for the bounded
 * diagnostic projection. It deliberately does not invent a proof order or a
 * minimal unsatisfiable core.
 */
export function createLocalPreviewResolutionExplanationsV1(
  input: LocalPreviewResolutionExplanationsInputV1,
): readonly string[] {
  const excludedNodeIds = new Set([
    ...input.hardExclusions,
    ...input.componentExclusions,
  ]);
  const hardPinVersions = new Map(input.hardPins.map(({ packageId, version }) => (
    [packageId, version] as const
  )));
  const limit = localPreviewViewModelProfileV1.diagnosticExplanations;
  const visibleReasonLimit = input.reasons.length > limit ? limit - 1 : limit;
  const explanations = [...new Set(input.reasons.slice(0, visibleReasonLimit).map((reason) => (
    explanationForReason(
      reason,
      input,
      excludedNodeIds,
      hardPinVersions,
    )
  )))];
  if (
    explanations.length <= limit
    && explanations.length === input.reasons.length
  ) {
    return Object.freeze(explanations);
  }
  const visibleCount = limit - 1;
  const visible = explanations.slice(0, visibleCount);
  return Object.freeze([
    ...visible,
    `Another ${input.reasons.length - visible.length} dependency requirements are hidden.`,
  ]);
}
