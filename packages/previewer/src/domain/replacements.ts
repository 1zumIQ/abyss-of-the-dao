import { hasFullBuiltinDlcs, injectionId, isCardOwner } from '@daoyuan/content/workshop-identity';
import { injectionReplacements } from '@daoyuan/card-data/character-pool-dlc';
import { installationInjectionVersion, replacementOwnerChanged, replacementWrite } from '@daoyuan/domain/tavern/installation';
import type { createLocalPreviewCoreReplacementSource } from './core-originals';
import { previewerEntryKind } from './kinds';
import { directoryRowIssues, directoryUids } from '@daoyuan/card-data/bundles';
import type { PublishedReplacement } from '@daoyuan/domain/entry-content';
import { characterPoolInstallationIssues, type CharacterPoolInstallationIssue } from '@daoyuan/domain/tavern/replacement-content';
import { cardEntryOwner, type CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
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

import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import type { InstalledContentObservation } from './installed-content';
import { workshopTavernReleaseCoordinateKeyV1 as releaseKey } from '@daoyuan/domain/tavern';
import { hydratedReleaseLookup, previewReleaseEntries, type HydratedReleaseDocumentClosureV1, type HydratedReleaseDocumentV1 } from './release-document-closure';
import { deepFreezeLocalPreviewValue } from './deep-freeze';

/** One exact, verified release of the configuration a replacement analysis reads. */
export type LocalPreviewReplacementRelease = Pick<HydratedReleaseDocumentV1, 'packageId' | 'version' | 'document'>;

type CapturedCore = NonNullable<ReturnType<typeof createLocalPreviewCoreReplacementSource>>;

/** Pure merge callers need only published originals. Capture-backed previews also resolve physical records. */
export type LocalPreviewCoreReplacementSource = Pick<CapturedCore, 'version' | 'original' | 'history'>
  & Partial<Pick<CapturedCore, 'preinstalledDlcs' | 'canReplace' | 'observed' | 'compare' | 'observe' | 'historicalInjections'>>
  & Readonly<{
    definitions: ReadonlyMap<string, Pick<CardBuiltinEntry, 'kind'> & Partial<Pick<CardBuiltinEntry, 'sourceBinding'>>>;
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
  /** Injection cannot run on the exact core. `source` is how the card names the entry. */
  | (Readonly<{ kind: 'character-pool'; coreVersion: string; source?: Readonly<{ title: string; uid?: number }> }>
    & CharacterPoolInstallationIssue);

export type LocalPreviewReplacementAnalysis = Readonly<{
  directoryEdit?: true;
  /** Restoring any of these targets invalidates the effective injection check. */
  injectionReads?: readonly string[];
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
export { characterPoolIssueReasons } from '@daoyuan/domain/tavern/replacement-content';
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
  const pool = installationInjectionVersion(input.core?.version, input.installedBuiltinDlcs, input.releases);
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
        if (cardEntryOwner(core, entryId) !== id) return undefined;
        return core.canReplace?.(entryId) === false ? undefined : core.definitions.get(entryId);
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
  const directories = new Map<number, string>();
  const injectionReads: string[] = [];
  let directoryEdit = false;
  if (core && hasFullBuiltinDlcs(core.version)) {
    const uids = new Set<number>(Object.values(directoryUids));
    for (const [entryId, { sourceBinding }] of core.definitions) {
      if (sourceBinding?.sourceType !== 'worldbook' || !uids.has(sourceBinding.sourceId)) continue;
      directories.set(sourceBinding.sourceId, entryId);
      const after = targets.find(item => item.target.packageId === DAOYUAN_CORE_ID && item.target.entryId === entryId);
      const original = after?.content && core.original(entryId);
      if (after?.content && original && workshopTextBody(original) !== workshopTextBody(after.content)) directoryEdit = true;
    }
  }
  if (pool) {
    const effective = (entryId: string) => {
      const record = core?.observed?.(entryId);
      if (!core || !record) return;
      const key = workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId });
      const before = installed.get(key);
      const after = targets.find(item => item.target.packageId === DAOYUAN_CORE_ID && item.target.entryId === entryId);
      const restored = input.restores?.has(key) === true;
      if (!before && !after && !restored) return record;
      const original = before && after ? null : core.original(entryId);
      const content = after ? after.content : original;
      if (!content) return;
      if (after) injectionReads.push(key);
      const previous = before ? before.content : original;
      const { kind } = record.observable;
      const { observable } = previewerEntryKind(kind).tavern!;
      const project = (value: WorkshopEntryPatchJson) =>
        observable(kind === 'regex' ? value : (value as { worldbook: unknown }).worldbook);
      const written = replacementWrite({
        // An entry that only loses its patches returns to the original by itself.
        write: restored && (after || !before) ? 'restore' : 'reconcile',
        content,
        sourceContent: replacementOwnerChanged(before?.ownerVersion, core.version) ? undefined : previous ?? undefined,
      }, record.observable, project, value => value);
      return written ? { ...record, observable: written } : record;
    };
    const invalid = characterPoolInstallationIssues(core?.version, pool, targets, {
      directoryUids, directoryRowIssues,
      effective(entryId) {
        const value = effective(entryId)?.observable;
        return value?.kind === 'worldbook' ? { worldbook: value.content } : value?.content;
      },
      directory(uid) {
        const entryId = directories.get(uid);
        if (!entryId) return;
        const record = effective(entryId);
        if (record?.observable.kind !== 'worldbook') return { entryId };
        return { entryId, record: { name: record.sourceName, content: record.observable.content.content } };
      },
    });
    // A target that failed to merge already has its own finding.
    const unmerged = new Set(targets.flatMap(({ status, target }) => (
      status !== 'merged' && target.packageId === DAOYUAN_CORE_ID ? [target.entryId] : [])));
    for (const issue of invalid) {
      if (unmerged.has(issue.entryId)) continue;
      const binding = core?.definitions.get(issue.entryId)?.sourceBinding;
      issues.push({
        kind: 'character-pool', coreVersion: core?.version ?? pool, ...issue,
        ...(binding && { source: {
          title: binding.sourceName, ...(binding.sourceType === 'worldbook' && { uid: binding.sourceId }),
        } }),
      });
    }
  }

  return deepFreezeLocalPreviewValue({
    targets, issues, ...(directoryEdit && { directoryEdit: true as const }),
    ...(injectionReads.length && { injectionReads }),
  });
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
        return core?.history.get(version)?.get(entryId);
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
    return input.core && cardEntryOwner(input.core, input.target.entryId) === input.target.packageId ? input.core.original(input.target.entryId) : null;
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
  /** Built-in targets no patch writes whose local edit a restore can replace with the original. */
  restorable: ReadonlySet<string>;
}>;
