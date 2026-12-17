import { formatJsonPointer, parseJsonPointer, readJsonPath, type JsonSlot } from '@daoyuan/schema/json-pointer';
import { sameParsedJson } from '@daoyuan/schema/canonical-json';
// The default import is the one both the CommonJS and ESM builds provide to
// Node's native loader; their named exports are not statically detectable.
import jsonPatch from 'fast-json-patch';

const { applyPatch, JsonPatchError } = jsonPatch;
type JsonPatchError = InstanceType<typeof JsonPatchError>;
import type { z } from 'zod';

import {
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
} from './contracts';

/**
 * Copy each JSON container independently, including repeated references.
 * Patch operations mutate their input and may edit an earlier inserted value.
 * Sharing immutable strings avoids serializing a large body once per provider.
 */
export function copyPatchJson(value: WorkshopEntryPatchJson): WorkshopEntryPatchJson {
  if (value === null || typeof value !== 'object') return value;
  if (Array.isArray(value)) return value.map(copyPatchJson);
  const copy = { ...value };
  for (const key of Object.keys(copy)) {
    const child = copy[key]!;
    if (child !== null && typeof child === 'object') copy[key] = copyPatchJson(child);
  }
  return copy;
}

/** Whether two slots hold the same JSON value, or are both absent. */
export function workshopEntryPatchSlotsEqual(
  left: JsonSlot,
  right: JsonSlot,
): boolean {
  if (left === right) return true;
  if (left === null || right === null || typeof left !== 'object' || typeof right !== 'object') return false;
  return sameParsedJson(left, right);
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

export type WorkshopEntryPatchEvaluation<Content = unknown> =
  | Readonly<{ ok: true; content: WorkshopEntryPatchJson & Content }>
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
    .filter((pointer) => {
      const path = parseJsonPointer(pointer);
      return path !== null && !workshopEntryPatchSlotsEqual(readJsonPath(original, path), readJsonPath(result, path));
    })
    .map((pointer) => ({ pointer, message: 'A patch cannot change an identifying field of its target' }));
}

/** Schema issues of a result, located by JSON Pointer. */
export function workshopEntryContentIssues(
  schema: Pick<z.ZodType, 'safeParse'>,
  content: WorkshopEntryPatchJson,
): readonly WorkshopEntryPatchIssue[] {
  const parsed = schema.safeParse(content);
  if (parsed.success) return [];
  return parsed.error.issues.map((issue) => ({
    pointer: formatJsonPointer(issue.path),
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
export function evaluateWorkshopEntryPatch<Schema extends Pick<z.ZodType, 'safeParse'>>(input: Readonly<{
  original: WorkshopEntryPatchJson;
  patch: readonly WorkshopEntryPatchOperation[];
  /** The fields that identify an entry of the target's kind. */
  identityPointers: readonly string[];
  /** The content schema of the target kind that the result must satisfy. */
  contentSchema: Schema;
}>): WorkshopEntryPatchEvaluation<z.input<Schema>> {
  let content: WorkshopEntryPatchJson;
  try {
    content = applyPatch(
      copyPatchJson(input.original),
      input.patch.map(operation => 'value' in operation
        ? { ...operation, value: copyPatchJson(operation.value) }
        : operation),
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
  // Validation proves the input shape. Return the patched bytes' value,
  // keeping any normalization or defaults out of signed content.
  return { ok: true, content: content as WorkshopEntryPatchJson & z.input<Schema> };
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
