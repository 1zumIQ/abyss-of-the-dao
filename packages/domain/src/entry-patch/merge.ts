import { compareUtf16CodeUnits } from '@daoyuan/schema/text';
import type { z } from 'zod';

import {
  evaluateWorkshopEntryPatch,
  WORKSHOP_ENTRY_PATCH_MISSING,
  workshopEntryContentIssues,
  workshopEntryPatchSlotsEqual,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchIssue,
  type WorkshopEntryPatchSlot,
} from './apply';
import {
  formatWorkshopEntryPatchPointer,
  type WorkshopEntryPatchDeclarationRef,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from './contracts';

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
export type WorkshopEntryPatchDeclaration = WorkshopEntryPatchDeclarationRef & Readonly<{
  /** Position of the declaring package in the resolver load order. */
  loadOrder: number;
  patch: readonly WorkshopEntryPatchOperation[];
}>;

/** A field of the merged content that differs from the original, and who set it. */
export type WorkshopEntryMergedChange = Readonly<{
  pointer: string;
  contributors: readonly WorkshopEntryPatchDeclarationRef[];
}>;

/** A field several valid patches set to values that cannot coexist. */
export type WorkshopEntryMergeConflict = Readonly<{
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
        failure: WorkshopEntryPatchFailure;
      }>[];
    }>
  | Readonly<{ status: 'conflict'; conflicts: readonly WorkshopEntryMergeConflict[] }>
  | Readonly<{
      status: 'invalid-result';
      issues: readonly WorkshopEntryPatchIssue[];
      contributors: readonly WorkshopEntryPatchDeclarationRef[];
    }>;

type Candidate = Readonly<{ value: WorkshopEntryPatchSlot; declarations: readonly WorkshopEntryPatchDeclaration[] }>;

function declarationRef(declaration: WorkshopEntryPatchDeclarationRef): WorkshopEntryPatchDeclarationRef {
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

function isPlainObject(value: WorkshopEntryPatchSlot): value is { [key: string]: WorkshopEntryPatchJson } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Groups candidates that propose the same value, keeping declaration order. */
function distinctCandidates(candidates: readonly Candidate[]): Candidate[] {
  const groups: Candidate[] = [];
  for (const candidate of candidates) {
    const index = groups.findIndex(({ value }) => workshopEntryPatchSlotsEqual(value, candidate.value));
    if (index < 0) {
      groups.push(candidate);
    } else {
      groups[index] = {
        value: groups[index]!.value,
        declarations: [...groups[index]!.declarations, ...candidate.declarations],
      };
    }
  }
  return groups;
}

function keepsPrefix(value: WorkshopEntryPatchSlot, prefix: readonly WorkshopEntryPatchJson[]): value is WorkshopEntryPatchJson[] {
  return Array.isArray(value)
    && value.length > prefix.length
    && workshopEntryPatchSlotsEqual(value.slice(0, prefix.length), [...prefix]);
}

type MergeState = {
  readonly changes: WorkshopEntryMergedChange[];
  readonly conflicts: WorkshopEntryMergeConflict[];
};

function contributorsOf(candidates: readonly Candidate[]): WorkshopEntryPatchDeclarationRef[] {
  return candidates
    .flatMap(({ declarations }) => declarations)
    .sort(compareWorkshopEntryPatchDeclarations)
    .map(declarationRef);
}

/**
 * Records the fields one agreed value changes, at the deepest location that
 * differs: an object that replaced its parent counts only for the members it
 * changed, and an array counts as one value.
 */
function recordChanges(
  tokens: readonly string[],
  original: WorkshopEntryPatchSlot,
  value: WorkshopEntryPatchSlot,
  contributors: readonly WorkshopEntryPatchDeclarationRef[],
  state: MergeState,
): void {
  if (workshopEntryPatchSlotsEqual(original, value)) return;
  if (!isPlainObject(original) || !isPlainObject(value)) {
    state.changes.push({ pointer: formatWorkshopEntryPatchPointer(tokens), contributors });
    return;
  }
  const added = Object.keys(value).filter((key) => !Object.hasOwn(original, key)).sort(compareUtf16CodeUnits);
  for (const key of [...Object.keys(original), ...added]) {
    recordChanges(
      [...tokens, key],
      Object.hasOwn(original, key) ? original[key]! : WORKSHOP_ENTRY_PATCH_MISSING,
      Object.hasOwn(value, key) ? value[key]! : WORKSHOP_ENTRY_PATCH_MISSING,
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
  original: WorkshopEntryPatchSlot,
  changed: readonly Candidate[],
  state: MergeState,
): WorkshopEntryPatchSlot {
  if (changed.length === 0) return original;
  const pointer = formatWorkshopEntryPatchPointer(tokens);
  const distinct = distinctCandidates(changed);
  if (distinct.length === 1) {
    recordChanges(tokens, original, distinct[0]!.value, contributorsOf(distinct), state);
    return distinct[0]!.value;
  }

  // Objects merge by member, including independent additions to an object the
  // original lacks. A deletion or a change of type is not an object here, so
  // it conflicts with any different edit to the value or its descendants.
  if (
    (original === WORKSHOP_ENTRY_PATCH_MISSING || isPlainObject(original))
    && distinct.every(({ value }) => isPlainObject(value))
  ) {
    const base = original === WORKSHOP_ENTRY_PATCH_MISSING ? {} : original;
    const added = new Set<string>();
    for (const { value } of distinct) {
      for (const key of Object.keys(value as object)) {
        if (!Object.hasOwn(base, key)) added.add(key);
      }
    }
    const merged: { [key: string]: WorkshopEntryPatchJson } = {};
    for (const key of [...Object.keys(base), ...[...added].sort(compareUtf16CodeUnits)]) {
      const member: WorkshopEntryPatchSlot = Object.hasOwn(base, key) ? base[key]! : WORKSHOP_ENTRY_PATCH_MISSING;
      const memberChanged = distinct
        .map(({ value, declarations }): Candidate => {
          const object = value as { [key: string]: WorkshopEntryPatchJson };
          return {
            value: Object.hasOwn(object, key) ? object[key]! : WORKSHOP_ENTRY_PATCH_MISSING,
            declarations,
          };
        })
        .filter(({ value }) => !workshopEntryPatchSlotsEqual(value, member));
      const result = mergeSlot([...tokens, key], member, memberChanged, state);
      if (result !== WORKSHOP_ENTRY_PATCH_MISSING) merged[key] = result;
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
    && distinct.every(({ value }) => keepsPrefix(value, original))
  ) {
    const ordered = [...distinct].sort((left, right) => compareWorkshopEntryPatchDeclarations(
      [...left.declarations].sort(compareWorkshopEntryPatchDeclarations)[0]!,
      [...right.declarations].sort(compareWorkshopEntryPatchDeclarations)[0]!,
    ));
    state.changes.push({ pointer, contributors: contributorsOf(ordered) });
    return [
      ...original,
      ...ordered.flatMap(({ value }) => (value as WorkshopEntryPatchJson[]).slice(original.length)),
    ];
  }

  // Scalars, complete text and script bodies, other arrays and non-append
  // edits to an array are indivisible: divergent results conflict here.
  state.conflicts.push({ pointer, contributors: contributorsOf(distinct) });
  return original;
}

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
 */
export function mergeWorkshopEntryPatches(input: Readonly<{
  original: WorkshopEntryPatchJson;
  declarations: readonly WorkshopEntryPatchDeclaration[];
  /** The fields that identify an entry of the target's kind. */
  identityPointers: readonly string[];
  /** The content schema of the target kind that every result must satisfy. */
  contentSchema: z.ZodType;
}>): WorkshopEntryMergeResult {
  const declarations = [...input.declarations].sort(compareWorkshopEntryPatchDeclarations);
  const failures: Array<Readonly<{
    declaration: WorkshopEntryPatchDeclarationRef;
    failure: WorkshopEntryPatchFailure;
  }>> = [];
  const results: { declaration: WorkshopEntryPatchDeclaration; content: WorkshopEntryPatchJson }[] = [];
  for (const declaration of declarations) {
    const evaluation = evaluateWorkshopEntryPatch({
      original: input.original,
      patch: declaration.patch,
      identityPointers: input.identityPointers,
      contentSchema: input.contentSchema,
    });
    if (evaluation.ok) {
      results.push({ content: evaluation.content, declaration });
    } else {
      failures.push({ declaration: declarationRef(declaration), failure: evaluation.failure });
    }
  }
  if (failures.length > 0) return { status: 'invalid-patch', failures };

  return mergeEvaluatedEntryPatches({ ...input, evaluations: results });
}

/** Combine results already checked against the same original within one analysis. */
export function mergeEvaluatedEntryPatches(input: Readonly<{
  original: WorkshopEntryPatchJson;
  contentSchema: z.ZodType;
  evaluations: readonly Readonly<{ declaration: WorkshopEntryPatchDeclaration; content: WorkshopEntryPatchJson }>[];
}>): Exclude<WorkshopEntryMergeResult, { status: 'invalid-patch' }> {
  const results = input.evaluations.map(({ declaration, content }) => ({ value: content, declarations: [declaration] }));
  const declarations = input.evaluations.map(({ declaration }) => declaration);
  const state: MergeState = { changes: [], conflicts: [] };
  const merged = mergeSlot(
    [],
    input.original,
    results.filter(({ value }) => !workshopEntryPatchSlotsEqual(value, input.original)),
    state,
  );
  if (state.conflicts.length > 0) return { status: 'conflict', conflicts: state.conflicts };

  const contributors = declarations.map(declarationRef);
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
