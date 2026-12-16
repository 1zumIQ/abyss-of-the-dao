import type { CardBuiltinEntry } from '@daoyuan/domain/card-manifest';
import { effectiveReplacementSchema } from '@daoyuan/rules/entry/effective';
import {
  isWorkshopReplacementEntry,
  workshopEntryDefaultEnabled,
  workshopEntryIdentityPointers,
} from '@daoyuan/domain/entry-content/facts';
import {
  mergeWorkshopEntryPatches,
  workshopEntryPatchTargetKey,
  type WorkshopEntryPatch,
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
  invalidCharacterPoolSlots,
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

function replacementOf(entry: ReleaseEntry): Readonly<{
  target: WorkshopEntryPatchTarget;
  patch: WorkshopEntryPatch;
}> | null {
  return isWorkshopReplacementEntry(entry)
    ? entry
    : null;
}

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
  const hasReplacement = input.releases.some(({ document }) => (
    Object.values(document.entries).some((entry) => isWorkshopReplacementEntry(entry))
  ));
  if (!hasReplacement) return EMPTY_LOCAL_PREVIEW_REPLACEMENT_ANALYSIS_V1;

  const releases = input.releases.map(({ packageId, version, document }) => ({
    packageId, version, document, dependencies: normalizeReleaseRelations(document).dependencies,
  }));
  const loadOrder = input.resolvedOrder ?? replacementLoadOrder(input.core?.version ?? null, releases);
  if (!loadOrder) throw new TypeError('Replacement dependencies have a cycle');
  const position = new Map(loadOrder.map((id, index) => [id, index] as const));
  const owners = new Map(releases.map(({ packageId, document }) => [packageId, document.entries] as const));
  const nodes: ReplacementTargetNode[] = [
    ...(input.core === null ? [] : [{
      id: DAOYUAN_CORE_ID,
      version: input.core.version,
      loadOrder: position.get(DAOYUAN_CORE_ID) ?? 0,
      dependencyIds: [],
      entries: input.core.entries.map(({ entryId, kind }) => ({ entryId, kind, operation: 'add' as const })),
      replacements: [],
    }]),
    ...releases.map((release): ReplacementTargetNode => ({
      id: release.packageId,
      version: release.version,
      loadOrder: position.get(release.packageId) ?? loadOrder.length,
      dependencyIds: [...new Set(release.dependencies
        .map(({ targetId }) => targetId))],
      entries: Object.entries(release.document.entries).map(([entryId, entry]) => ({
        entryId,
        kind: entry.type,
        operation: isWorkshopReplacementEntry(entry) ? 'replace' as const : 'add' as const,
      })),
      replacements: Object.entries(release.document.entries).flatMap(([entryId, entry]) => {
        const replacement = replacementOf(entry);
        return replacement === null ? [] : [{ entryId, kind: entry.type, target: replacement.target }];
      }),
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
    const result = mergeWorkshopEntryPatches({
      original,
      declarations: group.declarations.map((declaration) => ({
        ...declaration,
        patch: replacementOf(owners.get(declaration.packageId)![declaration.entryId]!)!.patch,
      })),
      identityPointers: workshopEntryIdentityPointers(kind),
      contentSchema: effectiveReplacementSchema(kind, 'published'),
    });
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
  const contract = WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT;
  if (input.core !== null && owners.has(contract.dlcPackageId)) {
    const byTarget = new Map(targets.map((target) => [workshopEntryPatchTargetKey(target.target), target]));
    const invalid = invalidCharacterPoolSlots(input.core.version, entryId =>
      byTarget.get(workshopEntryPatchTargetKey({ packageId: DAOYUAN_CORE_ID, entryId }))?.expected);
    for (const { sourceEntryId } of invalid) {
      issues.push({ kind: 'character-pool-slot', entryId: sourceEntryId, coreVersion: input.core.version });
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
