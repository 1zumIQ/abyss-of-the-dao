import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { mergePublishedReplacements } from '@daoyuan/rules/entry/effective';
import {
  isWorkshopReplacementEntry,
  workshopEntryDefaultEnabled,
} from '@daoyuan/domain/entry-content/facts';
import {
  workshopEntryPatchTargetKey,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { ReleaseDocument, ReleaseDocumentEntry } from '@daoyuan/domain/registry/release-document';
import {
  analyzeReplacementTargets,
  replacementLoadOrder,
  normalizeReleaseRelations,
  DAOYUAN_CORE_ID,
  type ReplacementTargetIssue,
  type ReplacementTargetNode,
} from '@daoyuan/domain/resolution';
import {
  compareBinaryText,
} from '@daoyuan/domain/resolution/graph';
import {
  characterPoolSlotIssues,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

import { deepFreezeLocalPreviewValue } from './deep-freeze';

type WorkshopEntryKind = ReleaseDocumentEntry['type'];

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
  entries: readonly Pick<CardBuiltinEntry, 'entryId' | 'kind'>[];
  original(entryId: string): WorkshopEntryPatchJson | null;
}>;

export type LocalPreviewReplacementTargetStatus =
  | 'merged'
  /** The exact published original cannot be obtained; every change that needs it blocks. */
  | 'original-unavailable'
  | 'invalid-patch'
  | 'conflict'
  | 'invalid-result';

export type LocalPreviewReplacementField = Readonly<{
  pointer: string;
  contributors: readonly WorkshopEntryPatchDeclarationRef[];
}>;

/** One existing entry patched in place, with its providers in merge order. */
export type LocalPreviewReplacementTarget = Readonly<{
  target: WorkshopEntryPatchTarget;
  kind: WorkshopEntryKind;
  /** The exact selected version of the owner (`daoyuan.core` is the card's core version). */
  ownerVersion: string;
  declarations: readonly WorkshopEntryPatchDeclarationRef[];
  status: LocalPreviewReplacementTargetStatus;
  original: WorkshopEntryPatchJson | null;
  /** The merged expected content; null unless `merged`. */
  expected: WorkshopEntryPatchJson | null;
  changes: readonly LocalPreviewReplacementField[];
  conflicts: readonly LocalPreviewReplacementField[];
  failures: readonly Readonly<{
    declaration: WorkshopEntryPatchDeclarationRef;
    failure: WorkshopEntryPatchFailure;
  }>[];
  invalidPointers: readonly string[];
}>;

export type LocalPreviewReplacementIssue =
  | (Readonly<{ kind: 'target' }> & ReplacementTargetIssue)
  /** A merged character-pool slot is not the runtime's template for the exact core. */
  | Readonly<{ kind: 'character-pool-slot'; entryId: string; coreVersion: string }>;

export type LocalPreviewReplacementAnalysis = Readonly<{
  /** Resolver load order of the core and every release. */
  loadOrder: readonly string[];
  targets: readonly LocalPreviewReplacementTarget[];
  issues: readonly LocalPreviewReplacementIssue[];
}>;

export const EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1: LocalPreviewReplacementAnalysis = deepFreezeLocalPreviewValue({
  loadOrder: [],
  targets: [],
  issues: [],
});

export { workshopEntryPatchTargetKey as localPreviewReplacementTargetKey };

type ReleaseEntry = ReleaseDocument['entries'][string];

function addedContent(entry: ReleaseEntry | undefined): WorkshopEntryPatchJson | null {
  if (entry === undefined || isWorkshopReplacementEntry(entry)) return null;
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
}>): LocalPreviewReplacementAnalysis {
  const pool = input.releases.find(release => release.packageId === WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.dlcPackageId);
  const providers = input.releases.map(({ packageId, version, document }) => {
    const replacements = [];
    for (const [entryId, entry] of Object.entries(document.entries)) {
      if (isWorkshopReplacementEntry(entry)) replacements.push({ entryId, kind: entry.type, target: entry.target });
    }
    return { packageId, version, document, replacements };
  });
  if (!pool && providers.every(item => !item.replacements.length)) return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;

  const releases = providers.map(release => ({
    ...release, dependencies: normalizeReleaseRelations(release.document).dependencies,
  }));
  const loadOrder = input.resolvedOrder ?? replacementLoadOrder(input.core?.version ?? null, releases);
  if (!loadOrder) throw new TypeError('Replacement dependencies have a cycle');
  const position = new Map(loadOrder.map((id, index) => [id, index] as const));
  const owners = new Map(releases.map(({ packageId, document }) => [packageId, document.entries] as const));
  const builtins = new Map(input.core?.entries.map(entry => [entry.entryId, entry.kind]));
  const nodes: ReplacementTargetNode[] = [
    ...(input.core === null ? [] : [{
      id: DAOYUAN_CORE_ID,
      version: input.core.version,
      loadOrder: position.get(DAOYUAN_CORE_ID) ?? 0,
      dependencyIds: [],
      entry: (id: string) => {
        const kind = builtins.get(id);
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

  const targets = analysis.groups.map((group): LocalPreviewReplacementTarget => {
    const kind = group.kind as WorkshopEntryKind;
    const original = localPreviewReplacementOriginal({ core: input.core, owners, target: group.target });
    const declarations = group.declarations.map(({ packageId, version, entryId }) => ({ packageId, version, entryId }));
    const base = {
      target: group.target,
      kind,
      ownerVersion: group.ownerVersion,
      declarations,
      original,
      expected: null,
      changes: [],
      conflicts: [],
      failures: [],
      invalidPointers: [],
    };
    if (original === null) return { ...base, status: 'original-unavailable' };
    const result = mergePublishedReplacements(kind, original, group.declarations.map(declaration => ({
      ...declaration,
      // Only declarations collected from replacement entries reach this group.
      patch: (owners.get(declaration.packageId)![declaration.entryId]! as Extract<ReleaseEntry, { operation: 'replace' }>).patch,
    })));
    switch (result.status) {
      case 'merged':
        return { ...base, status: 'merged', expected: result.content, changes: result.changes };
      case 'invalid-patch':
        return { ...base, status: 'invalid-patch', failures: result.failures };
      case 'conflict':
        return { ...base, status: 'conflict', conflicts: result.conflicts };
      case 'invalid-result':
        return {
          ...base,
          status: 'invalid-result',
          invalidPointers: [...new Set(result.issues.map(({ pointer }) => pointer))].sort(compareBinaryText),
        };
    }
  });

  const issues: LocalPreviewReplacementIssue[] = analysis.issues.map((issue) => ({ kind: 'target', ...issue }));
  if (pool) {
    for (const { entryId } of characterPoolSlotIssues(input.core?.version, pool.version, targets, item => item.expected)) {
      issues.push({ kind: 'character-pool-slot', entryId, coreVersion: input.core?.version ?? pool.version });
    }
  }

  return deepFreezeLocalPreviewValue({ loadOrder, targets, issues });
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
    if (target.status !== 'merged' || target.expected === null || target.original === null) continue;
    const before = workshopEntryDefaultEnabled({ type: target.kind, content: target.original } as never);
    const after = workshopEntryDefaultEnabled({ type: target.kind, content: target.expected } as never);
    if (before !== after) defaults.set(workshopEntryPatchTargetKey(target.target), after);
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
  owners: ReadonlyMap<string, ReleaseDocument['entries']>;
  target: WorkshopEntryPatchTarget;
}>): WorkshopEntryPatchJson | null {
  if (input.target.packageId === DAOYUAN_CORE_ID) {
    return input.core?.original(input.target.entryId) ?? null;
  }
  return addedContent(input.owners.get(input.target.packageId)?.[input.target.entryId]);
}

/**
 * How the captured content of one proposed target compares with its expected
 * content, on controlled content only: `expected` needs no write to restore,
 * `differs` holds a local edit that changing patches or a restore discards,
 * `unverified` cannot be compared. `owner-changed`: the installed patches were
 * computed on another owner version (the card was replaced or the owner
 * package changes version), so saving rewrites the target from the new
 * owner's original whatever it now holds.
 */
export type LocalPreviewReplacementObservation = 'expected' | 'differs' | 'unverified' | 'owner-changed';

/**
 * Everything the configuration preview shows about in-place replacements.
 * The Worker derives it after each commit from verified sources only.
 */
export type LocalPreviewReplacementPreview = Readonly<{
  /** The installed configuration, from the captured Ledger's exact releases. */
  actual: LocalPreviewReplacementAnalysis | null;
  /** The proposed configuration. */
  proposed: LocalPreviewReplacementAnalysis | null;
  /** Per proposed target key: the captured content against its expected content. */
  observed: ReadonlyMap<string, LocalPreviewReplacementObservation>;
  /** Targets the player asked to restore to their expected content. */
  restores: ReadonlySet<string>;
}>;
