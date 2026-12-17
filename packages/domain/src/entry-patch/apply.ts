import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
// The default import is the one both the CommonJS and ESM builds provide to
// Node's native loader; their named exports are not statically detectable.
import jsonPatch, { type Operation } from 'fast-json-patch';

const { applyPatch, deepClone, JsonPatchError } = jsonPatch;
type JsonPatchError = InstanceType<typeof JsonPatchError>;
import type { z } from 'zod';

import {
  formatWorkshopEntryPatchPointer,
  parseWorkshopEntryPatchPointer,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from './contracts';

/** Marks an absent member, which differs from a present JSON `null`. */
export const WORKSHOP_ENTRY_PATCH_MISSING: unique symbol = Symbol('workshop-entry-patch-missing');
export type WorkshopEntryPatchSlot = WorkshopEntryPatchJson | typeof WORKSHOP_ENTRY_PATCH_MISSING;

function isPlainObject(value: unknown): value is Readonly<Record<string, WorkshopEntryPatchJson>> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The value a pointer names in a document, or the missing marker. */
export function readWorkshopEntryPatchSlot(
  document: WorkshopEntryPatchSlot,
  pointer: string,
): WorkshopEntryPatchSlot {
  const tokens = parseWorkshopEntryPatchPointer(pointer);
  if (tokens === null) return WORKSHOP_ENTRY_PATCH_MISSING;
  let current: WorkshopEntryPatchSlot = document;
  for (const token of tokens) {
    if (Array.isArray(current)) {
      if (!/^(?:0|[1-9][0-9]*)$/u.test(token)) return WORKSHOP_ENTRY_PATCH_MISSING;
      const index = Number(token);
      if (index >= current.length) return WORKSHOP_ENTRY_PATCH_MISSING;
      current = current[index]!;
    } else if (isPlainObject(current)) {
      if (!Object.hasOwn(current, token)) return WORKSHOP_ENTRY_PATCH_MISSING;
      current = current[token]!;
    } else {
      return WORKSHOP_ENTRY_PATCH_MISSING;
    }
  }
  return current;
}

/** Whether two slots hold the same JSON value, or are both absent. */
export function workshopEntryPatchSlotsEqual(
  left: WorkshopEntryPatchSlot,
  right: WorkshopEntryPatchSlot,
): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  return canonicalJsonEquals(left, right);
}

export type WorkshopEntryPatchIssue = Readonly<{
  /** JSON Pointer into the Entry Content the issue concerns. */
  pointer: string;
  message: string;
}>;

/**
 * Why one patch cannot be evaluated against its target. `operation-failed`
 * covers a failed `test` and every operation RFC 6902 rejects; the other two
 * reject a result that no longer is the target entry or no longer is valid
 * content of its kind.
 */
export type WorkshopEntryPatchFailure =
  | Readonly<{
      reason: 'operation-failed';
      /** Zero-based index of the operation that failed, in document order. */
      operationIndex: number;
      pointer: string;
      message: string;
    }>
  | Readonly<{ reason: 'identity-changed'; issues: readonly WorkshopEntryPatchIssue[] }>
  | Readonly<{ reason: 'content-invalid'; issues: readonly WorkshopEntryPatchIssue[] }>;

export function workshopEntryPatchFailurePointer(
  failure: Readonly<{ pointer: string }> | Readonly<{ issues: readonly WorkshopEntryPatchIssue[] }>,
): string | null {
  return 'pointer' in failure ? failure.pointer : failure.issues[0]?.pointer ?? null;
}

export type WorkshopEntryPatchEvaluation =
  | Readonly<{ ok: true; content: WorkshopEntryPatchJson }>
  | Readonly<{ ok: false; failure: WorkshopEntryPatchFailure }>;

/**
 * Identity fields whose value differs between the original and a result.
 * `identityPointers` are the fields that identify an entry of the target's
 * kind and therefore stay fixed under every patch; the entry-content contract
 * owns them per kind.
 */
export function workshopEntryIdentityIssues(
  identityPointers: readonly string[],
  original: WorkshopEntryPatchJson,
  result: WorkshopEntryPatchJson,
): readonly WorkshopEntryPatchIssue[] {
  return identityPointers
    .filter((pointer) => !workshopEntryPatchSlotsEqual(
      readWorkshopEntryPatchSlot(original, pointer),
      readWorkshopEntryPatchSlot(result, pointer),
    ))
    .map((pointer) => ({ pointer, message: 'A patch cannot change an identifying field of its target' }));
}

/** Schema issues of a result, located by JSON Pointer. */
export function workshopEntryContentIssues(
  schema: z.ZodType,
  content: WorkshopEntryPatchJson,
): readonly WorkshopEntryPatchIssue[] {
  const parsed = schema.safeParse(content);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    pointer: formatWorkshopEntryPatchPointer(issue.path.map(String)),
    message: issue.message,
  }));
}

/**
 * Evaluates one patch on its own copy of the target's published original.
 * Operations run in document order, so each `test`, `copy` and `move` sees the
 * original plus the earlier operations of the same patch. The original and the
 * operations are never mutated, and a patch never sees another provider's
 * result or the live Tavern record. Any failed operation rejects the patch.
 *
 * Identity is compared on the result instead of on the paths an operation
 * names, so a root replacement, an operation on a parent path and a move are
 * all held to it.
 */
export function evaluateWorkshopEntryPatch(input: Readonly<{
  original: WorkshopEntryPatchJson;
  patch: readonly WorkshopEntryPatchOperation[];
  /** The fields that identify an entry of the target's kind. */
  identityPointers: readonly string[];
  /** The content schema of the target kind that the result must satisfy. */
  contentSchema: z.ZodType;
}>): WorkshopEntryPatchEvaluation {
  let content: WorkshopEntryPatchJson;
  try {
    content = applyPatch(
      deepClone(input.original) as WorkshopEntryPatchJson,
      deepClone(input.patch) as Operation[],
      true,
      true,
      true,
    ).newDocument;
  } catch (error) {
    if (!(error instanceof JsonPatchError)) throw error;
    const operationIndex = error.index ?? 0;
    const failed = input.patch[operationIndex];
    return {
      ok: false,
      failure: {
        reason: 'operation-failed',
        operationIndex,
        pointer: failed?.path ?? '',
        message: operationFailureMessage(error),
      },
    };
  }
  const identityIssues = workshopEntryIdentityIssues(input.identityPointers, input.original, content);
  if (identityIssues.length > 0) {
    return { ok: false, failure: { reason: 'identity-changed', issues: identityIssues } };
  }
  const contentIssues = workshopEntryContentIssues(input.contentSchema, content);
  if (contentIssues.length > 0) {
    return { ok: false, failure: { reason: 'content-invalid', issues: contentIssues } };
  }
  return { ok: true, content };
}

/** A bounded, content-free reason: the library message embeds the document. */
function operationFailureMessage(error: JsonPatchError): string {
  switch (error.name) {
    case 'TEST_OPERATION_FAILED':
      return 'A test operation did not match its target';
    case 'OPERATION_PATH_UNRESOLVABLE':
    case 'OPERATION_FROM_UNRESOLVABLE':
      return 'An operation names a location that does not exist';
    case 'OPERATION_PATH_ILLEGAL_ARRAY_INDEX':
    case 'OPERATION_VALUE_OUT_OF_BOUNDS':
      return 'An operation names an array index out of bounds';
    case 'OPERATION_PATH_CANNOT_ADD':
      return 'An operation cannot add at its location';
    default:
      return 'An operation is not valid for its target';
  }
}
