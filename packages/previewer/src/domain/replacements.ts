import { injectionId, isCardOwner, ownsCardEntry } from '@daoyuan/content/workshop-identity';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { sameWorldbookRecord } from './kinds';
import { workshopDirectoryController } from '@daoyuan/domain/tavern/directory-contract';
import { compileDirectory, directoryUids } from '@daoyuan/card-data/bundles';
import type { PublishedReplacement } from '@daoyuan/domain/entry-content';
import { characterPoolSlotIssues } from '@daoyuan/domain/tavern/replacement-content';
import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { createPublishedReplacementMerger } from '@daoyuan/rules/entry/effective';
import {
  isWorkshopReplacementEntry,
  replacementDefaultEnabled,
} from '@daoyuan/domain/entry-content/facts';
import {
  workshopEntryPatchTargetKey,
  workshopTextBody,
  sameReplacementIdentity,
  type ReplacementIdentity,
  workshopEntryPatchDeclarationRef,
  type WorkshopEntryMergeResult,
  type WorkshopEntryMergedChange,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument } from '@daoyuan/domain/registry/release-document';
import {
  analyzeReplacementTargets,
  builtinDlcNode, normalizeReleaseRelations,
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
import { hydratedReleaseLookup, previewReleaseEntries, type HydratedReleaseDocumentClosureV1, type HydratedReleaseDocumentV1 } from './release-document-closure';
import { deepFreezeLocalPreviewValue } from './deep-freeze';

/** One exact, verified release of the configuration a replacement analysis reads. */
export type LocalPreviewReplacementRelease = Pick<HydratedReleaseDocumentV1, 'packageId' | 'version' | 'document'>;

/**
 * The exact card as the owner of built-in targets. `original` answers the
 * exact published Entry Content of one built-in entry, from registered card
 * source only, or null when it cannot be reconstructed.
 */
export type LocalPreviewCoreReplacementSource = Readonly<{
  version: string;
  definitions: ReadonlyMap<string, Pick<CardBuiltinEntry, 'kind'> & Partial<Pick<CardBuiltinEntry, 'sourceBinding'>>>;
  observedWorldbookBody?(entryId: string): string | undefined;
  compare?(entryId: string, expected: WorkshopEntryPatchJson): 'exact' | 'modified' | 'runtime-only' | null;
  original(entryId: string): WorkshopEntryPatchJson | null;
  /** Verified originals of earlier or later card versions, by version and entry ID. */
  history: ReadonlyMap<string, ReadonlyMap<string, WorkshopEntryPatchJson>>;
}>;

type FailedMerge = Extract<WorkshopEntryMergeResult, { status: 'invalid-patch' | 'conflict' }>;

/** Only a successful merge has an effective body or a changed default. */
export type LocalPreviewReplacementTarget = ReplacementIdentity<ReplacementTargetGroup['kind']> & (
  | PublishedReplacement & Readonly<{
      status: 'merged';
      /** Only versions whose signed changes required a three-way merge. */
      rebasedFrom?: readonly string[];
      changes: readonly WorkshopEntryMergedChange[];
      defaultEnabled?: boolean;
    }>
  | (Readonly<{ content: null }> & (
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
  directoryEdit?: true;
  targets: readonly LocalPreviewReplacementTarget[];
  issues: readonly LocalPreviewReplacementIssue[];
}>;

export function blockingReplacementTarget(analysis: LocalPreviewReplacementAnalysis) {
  const issue = analysis.issues[0];
  if (issue) return issue.kind === 'target' ? issue.target : { packageId: DAOYUAN_CORE_ID, entryId: issue.entryId };
  return analysis.targets.find(item => item.status !== 'merged')?.target;
}

export const EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1: LocalPreviewReplacementAnalysis = deepFreezeLocalPreviewValue({
  targets: [],
  issues: [],
});

export { workshopEntryPatchTargetKey as localPreviewReplacementTargetKey };
export { sameReplacementIdentity, workshopEntryPatchFailureLocation, type WorkshopEntryMergedChange } from '@daoyuan/domain/entry-patch';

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
  installedBuiltinDlcs?: readonly string[] | undefined;
  core: LocalPreviewCoreReplacementSource | null;
  releases: readonly LocalPreviewReplacementRelease[];
  installed?: LocalPreviewReplacementAnalysis | null;
  restores?: ReadonlySet<string>;
  closure?: HydratedReleaseDocumentClosureV1 | null;
}>): LocalPreviewReplacementAnalysis {
  const injection = input.core && input.installedBuiltinDlcs?.includes(injectionId) ? input.core : null;
  const pool = injection ?? input.releases.find(release => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  if (!pool && !input.releases.some(({ document }) => previewReleaseEntries(document).replacements.length)) {
    return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;
  }
  const releases = input.releases.map(({ packageId, version, document }) => {
    const { replacements } = previewReleaseEntries(document);
    const relations = normalizeReleaseRelations(document, input.core ? { coreVersion: input.core.version } : undefined);
    return { packageId, version, document, replacements, dependencies: relations.dependencies };
  });
  const { core } = input;
  const dlcs = core ? (input.installedBuiltinDlcs ?? []).map(id => builtinDlcNode(id, core.version)) : [];
  const loadOrder = input.resolvedOrder ?? replacementLoadOrder(core?.version ?? null, [...dlcs, ...releases]);
  if (!loadOrder) throw new TypeError('Replacement dependencies have a cycle');
  const position = new Map(loadOrder.map((id, index) => [id, index] as const));
  const owners = new Map(input.releases.map(release => [release.packageId, release]));
  const nodes: ReplacementTargetNode[] = [
    ...(core ? [DAOYUAN_CORE_ID, ...dlcs.map(dlc => dlc.packageId)].map((id): ReplacementTargetNode => ({
      id,
      version: core.version,
      loadOrder: position.get(id) ?? 0,
      dependencyIds: id === DAOYUAN_CORE_ID ? [] : [DAOYUAN_CORE_ID],
      entry(entryId) {
        if (!ownsCardEntry(core.version, { packageId: id, entryId })) return undefined;
        return core.definitions.get(entryId);
      },
      replacements: id === injectionId ? injectionReplacements(core.version) : [],
    })) : []),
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
    if (prior?.status === 'merged' && sameReplacementIdentity(prior, group)) return prior;
    return mergeLocalPreviewTarget(group, input.core, owners, input.closure);
  });

  const issues: LocalPreviewReplacementIssue[] = analysis.issues.map((issue) => ({ kind: 'target', ...issue }));
  let directoryEdit = false;
  if (input.core?.version === workshopDirectoryController.version) {
    const directories = Object.keys(directoryUids) as (keyof typeof directoryUids)[];
    for (const [entryId, { sourceBinding }] of input.core.definitions) {
      if (sourceBinding?.sourceType !== 'worldbook') continue;
      const uid = sourceBinding.sourceId;
      const kind = directories.find(name => directoryUids[name] === uid);
      if (!kind) continue;
      const key = workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId });
      const before = installed.get(key);
      const after = targets.find(item => item.target.packageId === DAOYUAN_CORE_ID && item.target.entryId === entryId);
      const original = before || after ? input.core.original(entryId) : null;
      const expected = after ? after.content : original;
      if (after?.content && original && workshopTextBody(original) !== workshopTextBody(after.content)) directoryEdit = true;
      if (!pool) continue;
      // Reconciliation preserves local edits while the projected record is unchanged.
      // Removing the last declaration instead compares against the published original.
      const previous = before ? before.content : original;
      const rewrite = expected !== null && (previous === null
        || (before !== undefined && before.ownerVersion !== input.core.version)
        || (after !== undefined && input.restores?.has(key))
        || !sameWorldbookRecord(previous, expected));
      const body = rewrite ? workshopTextBody(expected) : input.core.observedWorldbookBody?.(entryId);
      if (body !== undefined && !compileDirectory(kind, body)) {
        issues.push({ kind: 'character-pool-slot', entryId, coreVersion: input.core.version });
      }
    }
  }
  if (pool) {
    for (const { entryId } of characterPoolSlotIssues(input.core?.version, pool.version, targets)) {
      issues.push({ kind: 'character-pool-slot', entryId, coreVersion: input.core?.version ?? pool.version });
    }
  }

  return deepFreezeLocalPreviewValue({ targets, issues, ...(directoryEdit && { directoryEdit: true as const }) });
}

export function mergeLocalPreviewTarget(
  group: ReplacementTargetGroup,
  core: LocalPreviewCoreReplacementSource | null,
  owners: ReadonlyMap<string, LocalPreviewReplacementRelease>,
  closure?: HydratedReleaseDocumentClosureV1 | null,
): LocalPreviewReplacementTarget {
  const { kind } = group;
  const original = localPreviewReplacementOriginal({ core, owners, target: group.target });
  const base = { target: group.target, kind, ownerVersion: group.ownerVersion };
  const declarations = () => group.declarations.map(workshopEntryPatchDeclarationRef);
  if (original === null) return { ...base, declarations: declarations(), status: 'original-unavailable', content: null };
  const { packageId, entryId } = group.target;
  const rebasedFrom = new Set<string>();
  const result = createPublishedReplacementMerger(kind, original, {
    historicalOriginal(version) {
      rebasedFrom.add(version);
      if (isCardOwner(packageId)) {
        return ownsCardEntry(version, group.target) ? core?.history.get(version)?.get(entryId) : undefined;
      }
      const release = hydratedReleaseLookup(closure ?? null).get(releaseKey(packageId, version));
      return addedContent(release?.document.entries[entryId], kind) ?? undefined;
    },
  })(group.declarations);
  switch (result.status) {
    case 'merged': {
      const { contributors, ...merged } = result;
      const before = replacementDefaultEnabled(kind, original);
      const after = replacementDefaultEnabled(kind, result.content);
      return {
        ...base, ...merged, declarations: contributors,
        ...(rebasedFrom.size && { rebasedFrom: [...rebasedFrom] }),
        ...(before === after ? {} : { defaultEnabled: after }),
      };
    }
    case 'invalid-patch':
    case 'conflict':
      return { ...base, ...result, declarations: declarations(), content: null };
    case 'invalid-result':
      return {
        ...base, status: 'invalid-result', declarations: result.contributors, content: null,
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
) {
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
  if (isCardOwner(input.target.packageId)) {
    return input.core && ownsCardEntry(input.core.version, input.target) ? input.core.original(input.target.entryId) : null;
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
        || (before.content !== after.content && !canonicalJsonEquals(before.content, after.content)),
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
