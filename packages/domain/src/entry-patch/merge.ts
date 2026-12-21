import { injectionForCard, injectionId } from '@daoyuan/content/workshop-identity';
import { formatJsonPointer, JSON_MISSING, type JsonSlot } from '@daoyuan/schema/json-pointer';
import { canonicalizeParsedJson } from '@daoyuan/schema/canonical-json';
import { compareUtf16CodeUnits, withNfcEvidence } from '@daoyuan/schema/text';
import type { z } from 'zod';

import {
  evaluateWorkshopEntryPatch,
  type InstalledEvaluation,
  type InstalledPatchFailure,
  workshopEntryContentIssues,
  workshopEntryPatchSlotsEqual,
  type WorkshopEntryPatchIssue,
} from './apply';
import {
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
  type WorkshopEntryEdits,
  type ReplacementIdentity,
  workshopEntryEdits,
} from './contracts';
import type { TextHistory } from './rebase';
import { mergeTextEdits, TEXT_POINTER, type TextEdit } from './text';

/**
 * Arrays that independent providers may each extend. Every other array is one
 * value: an index has no stable meaning once another provider removes or
 * reorders elements.
 */
export const WORKSHOP_ENTRY_APPENDABLE_POINTERS: readonly string[] = Object.freeze([
  '/images',
  '/worldbook/keys',
  '/worldbook/secondary_keys',
]);

/** One selected `replace` entry, with what orders it among the providers of its target. */
export type WorkshopEntryPatchDeclaration = WorkshopEntryPatchDeclarationRef & WorkshopEntryEdits & Readonly<{
  /** Position of the declaring package in the resolver load order. */
  loadOrder: number;
}>;

type PatchEntries = ReadonlyMap<string, WorkshopEntryEdits & Pick<ReplacementIdentity, 'kind' | 'target'>>;
type PatchRecord = Pick<ReplacementIdentity, 'target' | 'kind' | 'declarations'>
  & Partial<Pick<ReplacementIdentity, 'ownerVersion'>>;

function patchProvider(
  ref: WorkshopEntryPatchDeclarationRef,
  ownerVersion: string | undefined,
  membership: readonly string[] | undefined,
  externalVersion: string | undefined,
) {
  if (ref.packageId === injectionId && membership?.includes(injectionId)) {
    if (externalVersion !== undefined || (ownerVersion !== undefined && ref.version !== ownerVersion)
      || !injectionForCard(ref.version)) return;
    return 'builtin';
  }
  return externalVersion === ref.version ? 'release' : undefined;
}

/** Markers alone cannot prove a provider. Its exact Ledger release must be in the source even if no additions survive. */
export function missingReplacementProvider<Release extends Pick<WorkshopEntryPatchDeclarationRef, 'packageId' | 'version'>>(
  records: readonly ReplacementIdentity[],
  membership: readonly string[] | undefined,
  packages: readonly { release: Release }[],
  matchesLedger: (release: Release) => boolean,
) {
  if (!records.length) return;
  const versions = new Map<string, string>();
  for (const { release } of packages) {
    if (matchesLedger(release)) versions.set(release.packageId, release.version);
  }
  for (const record of records) {
    for (const ref of record.declarations) {
      if (!patchProvider(ref, record.ownerVersion, membership, versions.get(ref.packageId))) return { record, ref };
    }
  }
}

/**
 * Each side reads its own authenticated releases. Native injection declarations
 * belong to the recorded card version, even across an in-place upgrade.
 * Only the declarations actually recorded for this target participate.
 */
export function createWorkshopEntryPatchBinder(
  membership: readonly string[] | undefined,
  release: (packageId: string) => { version: string; entries: PatchEntries } | undefined,
  injection: (version: string) => PatchEntries,
) {
  const versions = new Map<string, PatchEntries>();
  function entriesFor(ref: WorkshopEntryPatchDeclarationRef, ownerVersion?: string) {
    const provider = release(ref.packageId);
    const source = patchProvider(ref, ownerVersion, membership, provider?.version);
    if (source === 'builtin') {
      if (!versions.has(ref.version)) versions.set(ref.version, injection(ref.version));
      return versions.get(ref.version);
    }
    return source === 'release' ? provider?.entries : undefined;
  }
  return (record: PatchRecord) => {
    const patches: WorkshopEntryPatchDeclaration[] = [];
    for (const [loadOrder, ref] of record.declarations.entries()) {
      const entries = entriesFor(ref, record.ownerVersion);
      if (!entries) return { reason: 'replacement-original-unavailable', ref } as const;
      const signed = entries.get(ref.entryId);
      if (signed?.kind !== record.kind || signed.target.packageId !== record.target.packageId
        || signed.target.entryId !== record.target.entryId) {
        return { reason: 'replacement-patch-invalid', ref } as const;
      }
      patches.push({ ...ref, loadOrder, ...workshopEntryEdits(signed) });
    }
    return { patches } as const;
  };
}

/** A field of the merged content that differs from the original, and who set it. */
export type WorkshopEntryMergedChange = Readonly<{
  pointer: string;
  contributors: readonly WorkshopEntryPatchDeclarationRef[];
}>;

/** A field several valid patches set to values that cannot coexist. */
export type WorkshopEntryMergeConflict = Readonly<{
  /** For an owner conflict, line refers to this author's original. */
  baseVersion?: string;
  line?: number;
  pointer: string;
  contributors: readonly WorkshopEntryPatchDeclarationRef[];
}>;

/**
 * The single result for one target. `invalid-patch` names declarations that
 * cannot be evaluated on their own; `conflict` names fields where valid
 * declarations disagree; `invalid-result` reports a combination of valid,
 * compatible declarations whose merged content is not valid content. Nothing
 * is ever dropped or partially applied to reach `merged`.
 */
export type WorkshopEntryMergeResult =
  | Readonly<{
      status: 'merged';
      content: WorkshopEntryPatchJson;
      /** Every declaration, in the order that fixes append order. */
      contributors: readonly WorkshopEntryPatchDeclarationRef[];
      changes: readonly WorkshopEntryMergedChange[];
    }>
  | Readonly<{
      status: 'invalid-patch';
      failures: readonly Readonly<{
        declaration: WorkshopEntryPatchDeclarationRef;
        failure: InstalledPatchFailure;
      }>[];
    }>
  | Readonly<{ status: 'conflict'; conflicts: readonly WorkshopEntryMergeConflict[] }>
  | Readonly<{
      status: 'invalid-result';
      issues: readonly WorkshopEntryPatchIssue[];
      contributors: readonly WorkshopEntryPatchDeclarationRef[];
    }>;

type Candidate = Readonly<{
  value: JsonSlot;
  declaration: WorkshopEntryPatchDeclarationRef;
  textEdits?: readonly TextEdit[] | undefined;
}>;

export function workshopEntryPatchDeclarationRef(declaration: WorkshopEntryPatchDeclarationRef): WorkshopEntryPatchDeclarationRef {
  return { packageId: declaration.packageId, version: declaration.version, entryId: declaration.entryId };
}

/**
 * Resolver load order, then package ID, then binary entry ID. Load order alone
 * orders packages; the package ID only keeps the order total when a caller
 * gives two packages one position. Package and package-entry IDs are ASCII, so
 * code-unit order is their binary order.
 */
export function compareWorkshopEntryPatchDeclarations(
  left: Pick<WorkshopEntryPatchDeclaration, 'packageId' | 'entryId' | 'loadOrder'>,
  right: Pick<WorkshopEntryPatchDeclaration, 'packageId' | 'entryId' | 'loadOrder'>,
): number {
  return left.loadOrder - right.loadOrder
    || compareUtf16CodeUnits(left.packageId, right.packageId)
    || compareUtf16CodeUnits(left.entryId, right.entryId);
}

function isPlainObject(value: JsonSlot): value is { [key: string]: WorkshopEntryPatchJson } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function keepsPrefix(value: JsonSlot, prefix: readonly WorkshopEntryPatchJson[]): value is WorkshopEntryPatchJson[] {
  return Array.isArray(value)
    && value.length > prefix.length
    && prefix.every((item, i) => workshopEntryPatchSlotsEqual(item, value[i]!));
}

type MergeState = {
  readonly changes: WorkshopEntryMergedChange[];
  readonly conflicts: WorkshopEntryMergeConflict[];
};

/**
 * Records the fields one agreed value changes, at the deepest location that
 * differs: an object that replaced its parent counts only for the members it
 * changed, and an array counts as one value.
 */
function recordChanges(
  tokens: readonly string[],
  original: JsonSlot,
  value: JsonSlot,
  contributors: readonly WorkshopEntryPatchDeclarationRef[],
  state: MergeState,
): void {
  if (workshopEntryPatchSlotsEqual(original, value)) return;
  if (!isPlainObject(original) || !isPlainObject(value)) {
    state.changes.push({ pointer: formatJsonPointer(tokens), contributors });
    return;
  }
  const added = Object.keys(value).filter((key) => !Object.hasOwn(original, key)).sort(compareUtf16CodeUnits);
  for (const key of [...Object.keys(original), ...added]) {
    recordChanges(
      [...tokens, key],
      Object.hasOwn(original, key) ? original[key]! : JSON_MISSING,
      Object.hasOwn(value, key) ? value[key]! : JSON_MISSING,
      contributors,
      state,
    );
  }
}

/**
 * Merges what every independent result holds at one location. `changed` lists
 * only the results that differ from the original there, already in
 * declaration order; an unchanged result agrees with the original at every
 * descendant and so takes no part below this location either.
 */
function mergeSlot(
  tokens: readonly string[],
  original: JsonSlot,
  changed: readonly Candidate[],
  state: MergeState,
): JsonSlot {
  if (changed.length === 0) return original;
  const pointer = formatJsonPointer(tokens);
  const first = changed[0]!.value;
  if (changed.every(item => workshopEntryPatchSlotsEqual(item.value, first))) {
    recordChanges(tokens, original, first, changed.map(item => item.declaration), state);
    return first;
  }

  // Objects merge by member, including independent additions to an object the
  // original lacks. A deletion or a change of type is not an object here, so
  // it conflicts with any different edit to the value or its descendants.
  if (
    (original === JSON_MISSING || isPlainObject(original))
    && changed.every(({ value }) => isPlainObject(value))
  ) {
    const base = original === JSON_MISSING ? {} : original;
    const added = new Set<string>();
    for (const { value } of changed) {
      for (const key of Object.keys(value as object)) {
        if (!Object.hasOwn(base, key)) added.add(key);
      }
    }
    const merged: { [key: string]: WorkshopEntryPatchJson } = {};
    for (const key of [...Object.keys(base), ...[...added].sort(compareUtf16CodeUnits)]) {
      const member: JsonSlot = Object.hasOwn(base, key) ? base[key]! : JSON_MISSING;
      const memberChanged = changed
        .map(({ value, declaration, textEdits }): Candidate => {
          const object = value as { [key: string]: WorkshopEntryPatchJson };
          return {
            value: Object.hasOwn(object, key) ? object[key]! : JSON_MISSING,
            declaration, textEdits,
          };
        })
        .filter(({ value }) => !workshopEntryPatchSlotsEqual(value, member));
      const result = mergeSlot([...tokens, key], member, memberChanged, state);
      if (result !== JSON_MISSING) merged[key] = result;
    }
    return merged;
  }

  // Independent appends keep the original as an unchanged prefix. The prefix
  // is kept once and each distinct suffix follows in declaration order; the
  // result is recomputed from the complete provider set, so repeating an
  // import cannot duplicate an item.
  if (
    WORKSHOP_ENTRY_APPENDABLE_POINTERS.includes(pointer)
    && Array.isArray(original)
    && changed.every(({ value }) => keepsPrefix(value, original))
  ) {
    const merged = [...original];
    const suffixes = new Set<string>();
    for (const { value } of changed) {
      // Only suffixes need deduplication. Every declaration still contributes.
      const suffix = (value as WorkshopEntryPatchJson[]).slice(original.length);
      const key = canonicalizeParsedJson(suffix);
      if (suffixes.has(key)) continue;
      suffixes.add(key);
      for (const item of suffix) merged.push(item);
    }
    state.changes.push({ pointer, contributors: changed.map(item => item.declaration) });
    return merged;
  }

  if (pointer === TEXT_POINTER && typeof original === 'string'
    && changed.every((item): item is Candidate & { textEdits: readonly TextEdit[] } => !!item.textEdits)) {
    const result = mergeTextEdits(original, changed);
    if (typeof result !== 'string') {
      state.conflicts.push({ pointer, ...result });
      return original;
    }
    state.changes.push({ pointer, contributors: changed.map(item => item.declaration) });
    return result;
  }

  // Scalars, complete text and script bodies, other arrays and non-append
  // edits to an array are indivisible: divergent results conflict here.
  state.conflicts.push({ pointer, contributors: changed.map(item => item.declaration) });
  return original;
}

type MergeInput = Readonly<{
  original: WorkshopEntryPatchJson;
  historicalOriginal?: TextHistory['original'];
  bodyHashes?: Map<string, string>;
  /** The fields that identify an entry of the target's kind. */
  identityPointers: readonly string[];
  /** The content schema of the target kind that every result must satisfy. */
  contentSchema: z.ZodType;
}>;

/**
 * Computes the one expected content of a target from its exact published
 * original and every selected declaration that patches it.
 *
 * Each declaration is evaluated independently on the same original. The
 * results are then merged by the actual JSON values at each location, so a
 * patch that replaces a whole object counts only for the members it changed,
 * and neither a shared target nor overlapping authored paths is a conflict by
 * itself. Load order decides append order and never a winner. The outcome is
 * a pure function of the original and the declaration set: selecting the same
 * packages in a different order yields the same content.
 *
 * One merger serves one verified original. It reuses identical signed edits
 * across source and target while merging each provider set in its own order.
 */
export function createWorkshopEntryPatchMerger(input: MergeInput) {
  const bodyHashes = input.bodyHashes ?? new Map<string, string>();
  const history: TextHistory | undefined = input.historicalOriginal && { original: input.historicalOriginal, upstream: new Map() };
  const known = new Map<object, { declaration: WorkshopEntryPatchDeclaration; result: InstalledEvaluation }>();
  function evaluate(declaration: WorkshopEntryPatchDeclaration) {
    const { patch, textPatch } = declaration;
    const key = patch ?? textPatch!;
    const prior = known.get(key);
    if (prior && prior.declaration.patch === patch && prior.declaration.textPatch === textPatch) return prior.result;
    const { original, identityPointers, contentSchema } = input;
    const result = evaluateWorkshopEntryPatch({ original, identityPointers, contentSchema, patch, textPatch, history }, bodyHashes);
    known.set(key, { declaration, result });
    return result;
  }
  return (declarations: readonly WorkshopEntryPatchDeclaration[]): WorkshopEntryMergeResult => withNfcEvidence(() => {
    const failures: Array<Readonly<{
      declaration: WorkshopEntryPatchDeclaration;
      failure: InstalledPatchFailure;
    }>> = [];
    const results: EvaluatedPatch[] = [];
    const conflicts: WorkshopEntryMergeConflict[] = [];
    for (const declaration of declarations) {
      const evaluation = evaluate(declaration);
      if (evaluation.ok) {
        results.push({ content: evaluation.content, textEdits: evaluation.textEdits, declaration });
      } else if ('conflict' in evaluation) {
        conflicts.push({ ...evaluation.conflict, contributors: [workshopEntryPatchDeclarationRef(declaration)] });
      } else {
        failures.push({ declaration, failure: evaluation.failure });
      }
    }
    if (failures.length > 0) return {
      status: 'invalid-patch',
      failures: failures.sort((a, b) => compareWorkshopEntryPatchDeclarations(a.declaration, b.declaration))
        .map(({ declaration, failure }) => ({ declaration: workshopEntryPatchDeclarationRef(declaration), failure })),
    };

    if (conflicts.length) return { status: 'conflict', conflicts };
    return mergeEvaluatedEntryPatches({ ...input, evaluations: results });
  });
}

type EvaluatedPatch = Readonly<{
  declaration: WorkshopEntryPatchDeclaration;
  content: WorkshopEntryPatchJson;
  textEdits?: readonly TextEdit[] | undefined;
}>;

/** Combine results checked against one original, in declaration order. */
export function mergeEvaluatedEntryPatches(input: Readonly<{
  original: WorkshopEntryPatchJson;
  contentSchema: z.ZodType;
  evaluations: readonly EvaluatedPatch[];
}>): Exclude<WorkshopEntryMergeResult, { status: 'invalid-patch' }> {
  const results = [...input.evaluations]
    .sort((a, b) => compareWorkshopEntryPatchDeclarations(a.declaration, b.declaration))
    .map(({ declaration, content, textEdits }) => ({ value: content, declaration: workshopEntryPatchDeclarationRef(declaration), textEdits }));
  const state: MergeState = { changes: [], conflicts: [] };
  const merged = mergeSlot(
    [],
    input.original,
    results.filter(({ value }) => !workshopEntryPatchSlotsEqual(value, input.original)),
    state,
  );
  if (state.conflicts.length > 0) return { status: 'conflict', conflicts: state.conflicts };

  const contributors = results.map(item => item.declaration);
  // Every result is valid content, so the root is present; independently valid
  // patches can still combine into content that is not.
  const content = merged as WorkshopEntryPatchJson;
  // Merging only combines values already checked for identity. Only a
  // combination of distinct edits can introduce a new schema violation.
  const combined = results.length > 1 && !results.some(result => result.value === content);
  const issues = combined ? workshopEntryContentIssues(input.contentSchema, content) : [];
  if (issues.length > 0) return { status: 'invalid-result', issues, contributors };
  return { status: 'merged', content, contributors, changes: state.changes };
}
