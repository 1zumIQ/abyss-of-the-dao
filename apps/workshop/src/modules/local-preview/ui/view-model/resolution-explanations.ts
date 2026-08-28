import type {
  LocalPreviewResolutionReasonV1,
  VerifiedPinnedRegistryIndexV1,
} from '@/modules/local-preview/domain';

import { localPreviewViewModelProfileV1 } from './profile';
import { localPreviewViewModelAccessibleNodeTitle } from './shared';

const INLINE_FACT_MAX_LENGTH = 96;
const INLINE_LIST_LIMIT = 3;
const EXPLANATION_MAX_LENGTH = 280;

export type LocalPreviewResolutionExplanationsInputV1 = Readonly<{
  reasons: readonly LocalPreviewResolutionReasonV1[];
  hardPins: readonly Readonly<{ packageId: string; version: string }>[];
  hardExclusions: readonly string[];
  componentExclusions: readonly string[];
  registryIndex: VerifiedPinnedRegistryIndexV1 | null;
}>;

function compactInlineFact(value: string): string {
  return value.length <= INLINE_FACT_MAX_LENGTH
    ? value
    : `${value.slice(0, INLINE_FACT_MAX_LENGTH - 1)}…`;
}

function compactExplanation(value: string): string {
  return value.length <= EXPLANATION_MAX_LENGTH
    ? value
    : `${value.slice(0, EXPLANATION_MAX_LENGTH - 1)}…`;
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
  return compactInlineFact(localPreviewViewModelAccessibleNodeTitle(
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
  const summary = visible.join('、');
  return values.length > INLINE_LIST_LIMIT
    ? `${summary} 等 ${values.length} 项`
    : summary;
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
        ? `${title}已锁定为 v${compactInlineFact(pinnedVersion)}，当前方案必须保留这个版本。`
        : `${title}的锁定版本当前不可用。`;
    }
    const availableVersions = versions(reason.allowedVersions);
    return availableVersions.length > 0
      ? `${title}是当前方案必须保留的内容，可选版本为 ${availableVersions}。`
      : `${title}是当前方案必须保留的内容，但当前没有可选版本。`;
  }
  if (reason.kind === 'dependency') {
    const source = quoteNode(reason.sourceNodeId, reason.sourceVersions);
    const target = quoteNode(reason.targetNodeId, reason.allowedVersions);
    const requirement = ranges(reason.ranges) || '已声明的版本范围';
    const premise = `${source}${versionSuffix(reason.sourceVersions)} 需要${target}满足 ${requirement}`;
    if (excludedNodeIds.has(reason.targetNodeId)) {
      return `${premise}，但${target}已准备移除。`;
    }
    const allowedVersions = versions(reason.allowedVersions);
    return allowedVersions.length === 0
      ? `${premise}，但当前方案没有可同时满足的版本。`
      : `${premise}；可匹配 ${allowedVersions}，但它与当前其它选择无法同时满足。`;
  }
  if (reason.kind === 'conflict') {
    const source = quoteNode(reason.sourceNodeId, [reason.sourceVersion]);
    const target = quoteNode(reason.targetNodeId, reason.targetVersions);
    const targetVersions = versionSuffix(reason.targetVersions);
    return `${source} v${compactInlineFact(reason.sourceVersion)} 与${target}${targetVersions} 冲突（范围 ${compactInlineFact(reason.range)}），不能同时保留。`;
  }
  if (reason.kind === 'no-versions') {
    const pinnedVersion = hardPinVersions.get(reason.nodeId);
    const title = quoteNode(reason.nodeId, reason.allowedVersions);
    if (pinnedVersion) {
      return `${title}锁定的 v${compactInlineFact(pinnedVersion)} 在当前依赖条件下不可用。`;
    }
    return excludedNodeIds.has(reason.nodeId)
      ? `${title}已准备移除，因此当前方案不会为它选择版本。`
      : `${title}在当前锁定、移除和版本要求下没有可选版本。`;
  }
  return `${reason.nodeIds.map((nodeId) => (
    quoteNode(nodeId, [])
  )).join('、')}形成循环依赖。`;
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
  const explanations = [...new Set(input.reasons.map((reason) => (
    compactExplanation(explanationForReason(
      reason,
      input,
      excludedNodeIds,
      hardPinVersions,
    ))
  )))];
  const limit = localPreviewViewModelProfileV1.diagnosticExplanations;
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
    `另有 ${input.reasons.length - visible.length} 条依赖条件未展开。`,
  ]);
}
