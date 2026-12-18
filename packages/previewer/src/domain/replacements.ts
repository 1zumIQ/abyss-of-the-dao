import { characterPoolSlotIssues } from '@daoyuan/domain/tavern/replacement-content';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { createPublishedReplacementMerger } from '@daoyuan/rules/entry/effective';
import {
  isWorkshopReplacementEntry,
  replacementDefaultEnabled,
} from '@daoyuan/domain/entry-content/facts';
import {
  workshopEntryPatchTargetKey,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryMergeResult,
  type WorkshopEntryMergedChange,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  analyzeReplacementTargets,
  replacementLoadOrder,
  DAOYUAN_CORE_ID,
  type ReplacementTargetGroup,
  type ReplacementTargetIssue,
  type ReplacementTargetNode,
} from '@daoyuan/domain/resolution';
import {
  compareBinaryText,
} from '@daoyuan/domain/resolution/graph';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { InstalledContentObservation } from './installed-content';
import { workshopTavernReleaseCoordinateKeyV1 as releaseKey } from '@daoyuan/domain/tavern';
import { hydratedReleaseLookup, previewReleaseEntries, type HydratedReleaseDocumentClosureV1 } from './release-document-closure';
import { deepFreezeLocalPreviewValue } from './deep-freeze';

/** One exact, verified release of the configuration a replacement analysis reads. */
export type LocalPreviewReplacementRelease = Readonly<{
  packageId: string;
  version: string;
  document: ReleaseDocument;
}>;

/**
 * The exact card as the owner of built-in targets. `original` answers the
 * exact published Entry Content of one built-in entry, from registered card
 * source only, or null when it cannot be reconstructed.
 */
export type LocalPreviewCoreReplacementSource = Readonly<{
  version: string;
  definitions: ReadonlyMap<string, Pick<CardBuiltinEntry, 'kind'>>;
  original(entryId: string): WorkshopEntryPatchJson | null;
  history?: ReadonlyMap<string, ReadonlyMap<string, WorkshopEntryPatchJson>>;
}>;

type FailedMerge = Extract<WorkshopEntryMergeResult, { status: 'invalid-patch' | 'conflict' }>;

/** Only a successful merge has an effective body or a changed default. */
export type LocalPreviewReplacementTarget = Pick<ReplacementTargetGroup, 'target' | 'kind' | 'ownerVersion'> & Readonly<{
  declarations: readonly WorkshopEntryPatchDeclarationRef[];
}> & (
  | Readonly<{
      status: 'merged';
      expected: WorkshopEntryPatchJson;
      /** Only versions whose signed changes required a three-way merge. */
      rebasedFrom?: readonly string[];
      changes: readonly WorkshopEntryMergedChange[];
      defaultEnabled?: boolean;
    }>
  | (Readonly<{ expected: null }> & (
      | FailedMerge
      | Readonly<{ status: 'original-unavailable' }>
      | Readonly<{ status: 'invalid-result'; invalidPointers: readonly string[] }>
    ))
);

export type LocalPreviewReplacementTargetStatus = LocalPreviewReplacementTarget['status'];

export type LocalPreviewReplacementIssue =
  | (Readonly<{ kind: 'target' }> & ReplacementTargetIssue)
  /** A merged character-pool slot is not the runtime's template for the exact core. */
  | Readonly<{ kind: 'character-pool-slot'; entryId: string; coreVersion: string }>;

export type LocalPreviewReplacementAnalysis = Readonly<{
  targets: readonly LocalPreviewReplacementTarget[];
  issues: readonly LocalPreviewReplacementIssue[];
}>;

export const EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1: LocalPreviewReplacementAnalysis = deepFreezeLocalPreviewValue({
  targets: [],
  issues: [],
});

export { workshopEntryPatchTargetKey as localPreviewReplacementTargetKey };
export { workshopEntryPatchFailureLocation, type WorkshopEntryMergedChange } from '@daoyuan/domain/entry-patch';

type ReplacementIdentity = Pick<LocalPreviewReplacementTarget, 'ownerVersion' | 'declarations'>;

/** Within a pinned Index the exact owner and ordered signed declarations fix the result. */
export function sameLocalPreviewReplacement(left: ReplacementIdentity, right: ReplacementIdentity): boolean {
  if (left === right) return true;
  return left.ownerVersion === right.ownerVersion
    && left.declarations.length === right.declarations.length
    && left.declarations.every((declaration, index) => {
      const other = right.declarations[index]!;
      return declaration.packageId === other.packageId
        && declaration.version === other.version
        && declaration.entryId === other.entryId;
    });
}

type ReleaseEntry = ReleaseDocument['entries'][string];

function addedContent(entry: ReleaseEntry | undefined, kind?: ReleaseEntry['type']): WorkshopEntryPatchJson | null {
  if (entry === undefined || isWorkshopReplacementEntry(entry) || (kind && entry.type !== kind)) return null;
  return entry.content as WorkshopEntryPatchJson;
}

/**
 * Checks and merges every in-place replacement of one configuration: the core
 * and the exact releases the resolver selected. Each target's declarations
 * are evaluated on the same exact published original and merged by field, so
 * the result depends only on the release set. The ordinary package graph is
 * already solved; content never changes it.
 */
export function analyzeLocalPreviewReplacements(input: Readonly<{
  /** Fresh proposals already have the resolver's order. Ledger reads reconstruct it. */
  resolvedOrder?: readonly string[];
  core: LocalPreviewCoreReplacementSource | null;
  releases: readonly LocalPreviewReplacementRelease[];
  installed?: LocalPreviewReplacementAnalysis | null;
  closure?: HydratedReleaseDocumentClosureV1 | null;
  bodyHashes?: Map<string, string> | undefined;
}>): LocalPreviewReplacementAnalysis {
  const pool = input.releases.find(release => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  if (!pool && !input.releases.some(({ document }) => previewReleaseEntries(document).replacements.length)) {
    return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;
  }
  const releases = input.releases.map(({ packageId, version, document }) => {
    const { replacements, relations } = previewReleaseEntries(document);
    return { packageId, version, document, replacements, dependencies: relations.dependencies };
  });
  const loadOrder = input.resolvedOrder ?? replacementLoadOrder(input.core?.version ?? null, releases);
  if (!loadOrder) throw new TypeError('Replacement dependencies have a cycle');
  const position = new Map(loadOrder.map((id, index) => [id, index] as const));
  const owners = new Map(input.releases.map(release => [release.packageId, release]));
  const builtins = input.core?.definitions;
  const nodes: ReplacementTargetNode[] = [
    ...(input.core === null ? [] : [{
      id: DAOYUAN_CORE_ID,
      version: input.core.version,
      loadOrder: position.get(DAOYUAN_CORE_ID) ?? 0,
      dependencyIds: [],
      entry: (id: string) => {
        const kind = builtins?.get(id)?.kind;
        return kind && { kind, operation: 'add' as const };
      },
      replacements: [],
    }]),
    ...releases.map((release): ReplacementTargetNode => ({
      id: release.packageId,
      version: release.version,
      loadOrder: position.get(release.packageId) ?? loadOrder.length,
      dependencyIds: [...new Set(release.dependencies
        .map(({ targetId }) => targetId))],
      entry(id) {
        const entry = release.document.entries[id];
        return entry && { kind: entry.type, operation: entry.operation };
      },
      replacements: release.replacements,
    })),
  ];
  const analysis = analyzeReplacementTargets(nodes);

  const installed = new Map(input.installed?.targets.map(item => [workshopEntryPatchTargetKey(item.target), item]));
  const targets = analysis.groups.map(group => {
    const prior = installed.get(workshopEntryPatchTargetKey(group.target));
    if (prior?.status === 'merged' && sameLocalPreviewReplacement(prior, group)) return prior;
    return mergeLocalPreviewTarget(group, input.core, owners, input.closure, input.bodyHashes);
  });

  const issues: LocalPreviewReplacementIssue[] = analysis.issues.map((issue) => ({ kind: 'target', ...issue }));
  if (pool) {
    for (const { entryId } of characterPoolSlotIssues(input.core?.version, pool.version, targets, item => item.expected)) {
      issues.push({ kind: 'character-pool-slot', entryId, coreVersion: input.core?.version ?? pool.version });
    }
  }

  return deepFreezeLocalPreviewValue({ targets, issues });
}

export function mergeLocalPreviewTarget(
  group: ReplacementTargetGroup,
  core: LocalPreviewCoreReplacementSource | null,
  owners: ReadonlyMap<string, LocalPreviewReplacementRelease>,
  closure?: HydratedReleaseDocumentClosureV1 | null,
  bodyHashes = new Map<string, string>(),
): LocalPreviewReplacementTarget {
  const { kind } = group;
  const original = localPreviewReplacementOriginal({ core, owners, target: group.target });
  const base = { target: group.target, kind, ownerVersion: group.ownerVersion };
  const declarations = () => group.declarations.map(({ packageId, version, entryId }) => ({ packageId, version, entryId }));
  if (original === null) return { ...base, declarations: declarations(), status: 'original-unavailable', expected: null };
  const { packageId, entryId } = group.target;
  const rebasedFrom = new Set<string>();
  const result = createPublishedReplacementMerger(kind, original, {
    bodyHashes,
    historicalOriginal(version) {
      rebasedFrom.add(version);
      if (packageId === DAOYUAN_CORE_ID) return core?.history?.get(version)?.get(entryId);
      const release = hydratedReleaseLookup(closure ?? null).get(releaseKey(packageId, version));
      return addedContent(release?.document.entries[entryId], kind) ?? undefined;
    },
  })(group.declarations);
  switch (result.status) {
    case 'merged': {
      const before = replacementDefaultEnabled(kind, original);
      const after = replacementDefaultEnabled(kind, result.content);
      return {
        ...base, status: 'merged', declarations: result.contributors, expected: result.content, changes: result.changes,
        ...(rebasedFrom.size && { rebasedFrom: [...rebasedFrom] }),
        ...(before === after ? {} : { defaultEnabled: after }),
      };
    }
    case 'invalid-patch':
    case 'conflict':
      return { ...base, ...result, declarations: declarations(), expected: null };
    case 'invalid-result':
      return {
        ...base, status: 'invalid-result', declarations: result.contributors, expected: null,
        invalidPointers: [...new Set(result.issues.map(({ pointer }) => pointer))].sort(compareBinaryText),
      };
  }
}

/**
 * The effective author default of every patched entry whose merged content
 * changes its native-switch default, keyed by target. Entries absent here
 * keep their published default.
 */
export function localPreviewReplacementEffectiveDefaults(
  analysis: LocalPreviewReplacementAnalysis,
): ReadonlyMap<string, boolean> {
  const defaults = new Map<string, boolean>();
  for (const target of analysis.targets) {
    if (target.status === 'merged' && target.defaultEnabled !== undefined) {
      defaults.set(workshopEntryPatchTargetKey(target.target), target.defaultEnabled);
    }
  }
  return defaults;
}

/**
 * The exact published original of one target in a configuration, or null
 * when it is unavailable. A target that loses its last provider while its
 * owner stays is restored to this content.
 */
export function localPreviewReplacementOriginal(input: Readonly<{
  core: LocalPreviewCoreReplacementSource | null;
  owners: ReadonlyMap<string, LocalPreviewReplacementRelease>;
  target: WorkshopEntryPatchTarget;
}>): WorkshopEntryPatchJson | null {
  if (input.target.packageId === DAOYUAN_CORE_ID) {
    return input.core?.original(input.target.entryId) ?? null;
  }
  return addedContent(input.owners.get(input.target.packageId)?.document.entries[input.target.entryId]);
}

type ReplacementComparison = Readonly<{
  before?: LocalPreviewReplacementTarget;
  after?: LocalPreviewReplacementTarget;
  contentChanged: boolean;
}>;

/** Compare controlled content once for both the entry diff and the provider list. */
export function compareLocalPreviewReplacements(
  actual: LocalPreviewReplacementAnalysis | null,
  proposed: LocalPreviewReplacementAnalysis | null,
): ReadonlyMap<string, ReplacementComparison> {
  const pairs = new Map<string, ReplacementComparison>();
  for (const before of actual?.targets ?? []) {
    pairs.set(workshopEntryPatchTargetKey(before.target), { before, contentChanged: true });
  }
  for (const after of proposed?.targets ?? []) {
    const key = workshopEntryPatchTargetKey(after.target);
    const before = pairs.get(key)?.before;
    pairs.set(key, before ? {
      before, after,
      contentChanged: before.status !== after.status
        || (before.expected !== after.expected && !canonicalJsonEquals(before.expected, after.expected)),
    } : { after, contentChanged: true });
  }
  return pairs;
}

export type LocalPreviewReplacementPreview = Readonly<{
  comparisons: ReturnType<typeof compareLocalPreviewReplacements>;
  /** The proposed configuration. */
  proposed: LocalPreviewReplacementAnalysis | null;
  /** Per proposed target key: the captured content against its expected content. */
  observed: ReadonlyMap<string, InstalledContentObservation>;
  /** Targets the player asked to restore to their expected content. */
  restores: ReadonlySet<string>;
}>;
