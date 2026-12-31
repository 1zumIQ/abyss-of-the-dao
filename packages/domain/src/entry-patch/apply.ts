import { formatJsonPointer, JSON_MISSING, jsonPointerSegments, parseJsonPointer, readJsonPath, type JsonSlot } from '@daoyuan/schema/json-pointer';
import { canonicalJsonByteLength, sameParsedJson } from '@daoyuan/schema/canonical-json';
// The default import is the one both the CommonJS and ESM builds provide to
// Node's native loader; their named exports are not statically detectable.
import jsonPatch from 'fast-json-patch';

const { applyOperation, JsonPatchError } = jsonPatch;
type JsonPatchError = InstanceType<typeof JsonPatchError>;
import type { z } from 'zod';

import {
  WORKSHOP_ENTRY_PATCH_LIMITS,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryEdits,
} from './contracts';
import { applyTextEdits, readTextEdits, TEXT_POINTER, workshopTextBody, matchesWorkshopTextBase, type TextEdit } from './text';
import { rebaseTextEdits, type TextHistory } from './rebase';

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

/** The bytes a `copy` duplicates. A missing source fails when the operation runs. */
function copiedByteLength(document: WorkshopEntryPatchJson, operation: WorkshopEntryPatchOperation): number {
  if (operation.op !== 'copy') return 0;
  const source = readJsonPath(document, jsonPointerSegments(operation.from));
  return source === JSON_MISSING ? 0 : canonicalJsonByteLength(source);
}

/**
 * RFC 6902 defines a `move` as a `remove` and a `copy` as a read, each followed
 * by an `add` of that value. fast-json-patch clones the whole document to check
 * `from`, and a move also clones the value at its destination, so reordering
 * small items would pay for every large one beside them. As in the library, an
 * index past the end of a list appends, because signed patches may rely on it.
 */
function moveOrCopy(
  document: WorkshopEntryPatchJson,
  { op, from, path }: Extract<WorkshopEntryPatchOperation, { from: string }>,
): WorkshopEntryPatchJson {
  const source = readJsonPath(document, jsonPointerSegments(from));
  if (source === JSON_MISSING) throw new JsonPatchError('Missing source', 'OPERATION_FROM_UNRESOLVABLE');
  const value = op === 'copy' ? copyPatchJson(source) : source;
  const target = op === 'copy' ? document : applyOperation(document, { op: 'remove', path: from }).newDocument;
  if (path === '') return value;
  const segments = jsonPointerSegments(path);
  const member = segments.at(-1)!;
  const parent = readJsonPath(target, segments.slice(0, -1));
  if (parent === JSON_MISSING || parent === null || typeof parent !== 'object') {
    throw new JsonPatchError('Missing destination', 'OPERATION_PATH_UNRESOLVABLE');
  }
  if (!Array.isArray(parent)) parent[member] = value;
  else if (member === '-') parent.push(value);
  else if (/^\d+$/u.test(member)) parent.splice(Number(member), 0, value);
  else throw new JsonPatchError('Not an array index', 'OPERATION_PATH_ILLEGAL_ARRAY_INDEX');
  return target;
}

function applyPatchOperation(
  document: WorkshopEntryPatchJson,
  operation: WorkshopEntryPatchOperation,
): WorkshopEntryPatchJson {
  if ('from' in operation) return moveOrCopy(document, operation);
  return applyOperation(
    document,
    'value' in operation ? { ...operation, value: copyPatchJson(operation.value) } : operation,
    true,
  ).newDocument;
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
 * covers RFC 6902 errors and the copy budget. Text failures name the authoring
 * version without exposing the body. Identity and schema checks apply to every
 * result.
 */
export type WorkshopEntryPatchFailure =
  | Readonly<{
      reason: 'operation-failed';
      /** Zero-based index of the operation that failed, in document order. */
      operationIndex: number;
      pointer: string;
      message: string;
    }>
  | Readonly<{
      reason: 'text-base-mismatch' | 'text-patch-invalid' | 'text-body-changed';
      pointer: typeof TEXT_POINTER;
      baseVersion: string;
    }>
  | Readonly<{ reason: 'identity-changed'; issues: readonly WorkshopEntryPatchIssue[] }>
  | Readonly<{ reason: 'content-invalid'; issues: readonly WorkshopEntryPatchIssue[] }>;

export function workshopEntryPatchFailurePointer(
  failure: Readonly<{ pointer: string }> | Readonly<{ issues: readonly WorkshopEntryPatchIssue[] }>,
): string | null {
  return 'pointer' in failure ? failure.pointer : failure.issues[0]?.pointer ?? null;
}

export type InstalledPatchFailure = WorkshopEntryPatchFailure
  | Readonly<{ reason: 'text-alignment-limit'; pointer: typeof TEXT_POINTER; baseVersion: string }>;

/** Where a failure points. A text failure also names the authoring version its reason concerns. */
export function workshopEntryPatchFailureLocation(failure: InstalledPatchFailure) {
  return {
    pointer: workshopEntryPatchFailurePointer(failure),
    ...('baseVersion' in failure && { baseVersion: failure.baseVersion }),
  };
}

export type WorkshopEntryPatchEvaluation<Content = unknown, Failure = WorkshopEntryPatchFailure> =
  | Readonly<{ ok: true; content: WorkshopEntryPatchJson & Content; textEdits?: readonly TextEdit[] }>
  | Readonly<{ ok: false; failure: Failure }>;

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

type ContentSchema = Pick<z.ZodType, 'safeParse'>;
type PatchInput<Schema extends ContentSchema> = WorkshopEntryEdits & Readonly<{
  original: WorkshopEntryPatchJson;
  identityPointers: readonly string[];
  contentSchema: Schema;
}>;
type Exact = { authoringVersion?: string | undefined; history?: never };
type Installation = { history: TextHistory | undefined; authoringVersion?: never };
export type InstalledEvaluation = WorkshopEntryPatchEvaluation<unknown, InstalledPatchFailure> | {
  ok: false;
  conflict: { pointer: typeof TEXT_POINTER; baseVersion: string; line: number };
};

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
export function evaluateWorkshopEntryPatch<Schema extends ContentSchema>(
  input: PatchInput<Schema> & Exact, bodyHashes?: Map<string, string>,
): WorkshopEntryPatchEvaluation<z.input<Schema>>;
export function evaluateWorkshopEntryPatch(
  input: PatchInput<ContentSchema> & Installation, bodyHashes: Map<string, string>,
): InstalledEvaluation;
export function evaluateWorkshopEntryPatch(
  input: PatchInput<ContentSchema> & (Exact | Installation), bodyHashes?: Map<string, string>,
): InstalledEvaluation {
  const { patch = [], textPatch } = input;
  let content = input.original;
  if (patch.length) content = copyPatchJson(content);
  let copiedBytes = 0;
  for (const [operationIndex, operation] of patch.entries()) {
    const failed = (message: string) => ({
      ok: false,
      failure: { reason: 'operation-failed', operationIndex, pointer: operation.path, message },
    } as const);
    copiedBytes += copiedByteLength(content, operation);
    if (copiedBytes > WORKSHOP_ENTRY_PATCH_LIMITS.copiedBytes) {
      return failed('The copy operations duplicate too much of the entry');
    }
    try {
      content = applyPatchOperation(content, operation);
    } catch (error) {
      if (!(error instanceof JsonPatchError)) throw error;
      return failed(operationFailureMessage(error));
    }
  }
  let textEdits: readonly TextEdit[] | null | undefined;
  if (textPatch) {
    const { baseVersion, diff } = textPatch;
    const body = workshopTextBody(input.original);
    const location = { pointer: TEXT_POINTER, baseVersion } as const;
    const mismatch = { ok: false, failure: { reason: 'text-base-mismatch', ...location } } as const;
    if (body === undefined) return mismatch;
    // Set only when the signed base is a historical body that needs a rebase.
    let historical: Readonly<{ base: string; history: TextHistory }> | undefined;
    if (!matchesWorkshopTextBase(body, textPatch, bodyHashes, input.authoringVersion)) {
      const { history } = input;
      if (!history) return mismatch;
      const base = workshopTextBody(history.original(baseVersion) ?? null);
      if (base === undefined || !matchesWorkshopTextBase(base, textPatch, bodyHashes)) return mismatch;
      historical = { base, history };
    }
    if (patch.length && workshopTextBody(content) !== body) {
      return { ok: false, failure: { reason: 'text-body-changed', ...location } };
    }
    textEdits = readTextEdits(historical?.base ?? body, diff);
    if (!textEdits) return { ok: false, failure: { reason: 'text-patch-invalid', ...location } };
    if (historical) {
      const rebased = rebaseTextEdits(historical.base, body, textEdits, historical.history);
      if (rebased === null) return { ok: false, failure: { reason: 'text-alignment-limit', ...location } };
      if (!Array.isArray(rebased)) return {
        ok: false, conflict: { ...location, ...rebased },
      };
      textEdits = rebased;
    }
    // A text-only edit copies just the two objects on its path.
    const entity = content as { worldbook: { content: string } };
    content = { ...entity, worldbook: { ...entity.worldbook, content: applyTextEdits(body, textEdits) } };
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
  return { ok: true, content, ...(textEdits && { textEdits }) };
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
