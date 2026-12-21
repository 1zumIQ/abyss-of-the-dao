import { JSON_MISSING, jsonPointerSegments, readJsonPath, type JsonSlot } from '@daoyuan/schema/json-pointer';
import {
  authoredPatchImageFailure,
  replacementImagePatch,
  workshopPatchedEntryContentSchema,
  type WorkshopDraftReplacementEntry,
  type WorkshopEntryKind,
  type WorkshopPatchedEntryContent,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntryKind,
  type WorkshopEntityEntryKind,
  isWorkshopReplacementEntry,
  replacementDefaultEnabled,
  workshopEntryDefaultPointer,
  workshopEntryIdentityPointers,
} from '@daoyuan/domain/entry-content/facts';
import {
  evaluateWorkshopEntryPatch,
  generateWorkshopEntryEdits,
  workshopDraftEntryEdits,
  type WorkshopEntryEdits,
  type WorkshopEntryPatch,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import type { PatchReference } from '@daoyuan/domain/entry-content/resource';
import type { ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';

import { WorkshopAuthoringError } from './contracts';

/** The exact original of a target at one owner version, as normalized Entry Content of its kind. */
export type DraftReplacementOriginal = Readonly<{
  kind: WorkshopEntryKind;
  ownerVersion: string;
  content: WorkshopEntryPatchJson;
}>;

/**
 * Why a patch cannot stand for its target: the patch itself fails, or its
 * result keeps an image that is not from the target, or
 * names an asset the Draft does not hold.
 */
export type DraftReplacementFailure =
  | WorkshopEntryPatchFailure
  | Readonly<{ reason: 'image-provenance'; pointer: string }>
  | Readonly<{ reason: 'asset-missing'; pointer: string; assetId: string }>;

export type DraftReplacementEvaluation =
  | Readonly<{ ok: true; content: WorkshopPatchedEntryContent<WorkshopEntryKind, 'draft'> }>
  | Readonly<{ ok: false; failure: DraftReplacementFailure }>;

type PatchObject = Readonly<{ [key: string]: WorkshopEntryPatchJson }>;

function isPatchObject(value: JsonSlot): value is PatchObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Evaluates a Draft replacement on its own copy of the exact original: the
 * patch must apply in document order, keep the target's identifying fields
 * and leave content its kind admits before publication resolves the Draft's
 * new images. Authoring, the editor form and the Agent tools share it.
 */
export function evaluateDraftReplacement(input: WorkshopEntryEdits & Readonly<{
  original: DraftReplacementOriginal;
  /** The Draft's own assets, which new images may name. */
  assetIds: ReadonlySet<string>;
}>, bodyHashes?: Map<string, string>): DraftReplacementEvaluation {
  const { kind, content: original } = input.original;
  const evaluated = evaluateWorkshopEntryPatch({
    original,
    patch: input.patch,
    textPatch: input.textPatch,
    authoringVersion: input.original.ownerVersion,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: workshopPatchedEntryContentSchema(kind, 'draft'),
  }, bodyHashes);
  if (!evaluated.ok) return evaluated;
  const patch = replacementImagePatch(kind, input);
  if (patch) {
    const failure = authoredPatchImageFailure(original, evaluated.content, { patch, ids: input.assetIds });
    if (failure !== null) return { ok: false, failure };
  }
  return evaluated;
}

/**
 * The patch that turns the original into the author's edited form; authors
 * never write patch syntax. An editor passes the `bodyHashes` it also gives
 * evaluateDraftReplacement, so the original body is hashed once.
 */
export function draftReplacementEdits(
  original: DraftReplacementOriginal,
  edited: WorkshopEntryPatchJson,
  byLine: boolean,
  bodyHashes?: Map<string, string>,
) {
  return generateWorkshopEntryEdits(
    original.content,
    withReplacementIdentity(original, edited),
    byLine ? original.ownerVersion : undefined,
    bodyHashes,
  );
}

/** The document with the member at `tokens` set to `value`; JSON_MISSING removes it. */
export function withSlot(
  document: WorkshopEntryPatchJson,
  tokens: readonly string[],
  value: JsonSlot,
): WorkshopEntryPatchJson {
  const [head, ...rest] = tokens;
  if (head === undefined) return value === JSON_MISSING ? document : value;
  if (!isPatchObject(document)) throw new TypeError('Expected an entry object');
  if (rest.length === 0) {
    const { [head]: _removed, ...others } = document;
    return value === JSON_MISSING ? others : { ...others, [head]: value };
  }
  const child = document[head];
  if (child === undefined) throw new TypeError('Missing entry field');
  return { ...document, [head]: withSlot(child, rest, value) };
}

/**
 * The edited form with the members at `paths` put back as the original has
 * them; a member the original lacks is removed.
 */
export function withOriginalSlots(
  original: WorkshopEntryPatchJson,
  edited: WorkshopEntryPatchJson,
  paths: readonly (readonly string[])[],
): WorkshopEntryPatchJson {
  let restored = edited;
  for (const tokens of paths) restored = withSlot(restored, tokens, readJsonPath(original, tokens));
  return restored;
}

/**
 * The edited form with the target's identifying fields restored from the
 * original: the editor locks them, so an edit never reaches them.
 */
export function withReplacementIdentity(
  original: DraftReplacementOriginal,
  edited: WorkshopEntryPatchJson,
): WorkshopEntryPatchJson {
  return withOriginalSlots(
    original.content,
    edited,
    workshopEntryIdentityPointers(original.kind).map(jsonPointerSegments),
  );
}

/** The effective default switch of a replacement's edited form. */
export { replacementDefaultEnabled };

/**
 * The edited form with its effective default switch set. The kind's native
 * switch may state the default inverted (a Regex's `disabled`), so it flips
 * the switch rather than writing the requested value.
 */
export function withReplacementDefaultEnabled(
  kind: WorkshopEntryKind,
  content: WorkshopEntryPatchJson,
  enabled: boolean,
): WorkshopEntryPatchJson {
  if (replacementDefaultEnabled(kind, content) === enabled) return content;
  const tokens = jsonPointerSegments(workshopEntryDefaultPointer(kind));
  return withSlot(content, tokens, readJsonPath(content, tokens) !== true);
}

function entityReplacement(
  type: WorkshopEntityEntryKind,
  target: WorkshopDraftReplacementEntry['target'],
  edits: WorkshopEntryEdits<WorkshopEntryPatch>,
) {
  return { type, operation: 'replace' as const, target, ...workshopDraftEntryEdits(edits) };
}

export function draftReplacementEntry(
  type: WorkshopEntryKind,
  target: WorkshopDraftReplacementEntry['target'],
  edits: WorkshopEntryEdits<WorkshopEntryPatch>,
): WorkshopDraftReplacementEntry {
  if (isWorkshopEntityEntryKind(type)) return entityReplacement(type, target, edits);
  if (!edits.patch || edits.textPatch) {
    throw new WorkshopAuthoringError('REPLACEMENT_PATCH_INVALID', 'Script and Regex replacements require JSON Patch only');
  }
  return { type, operation: 'replace', target, patch: edits.patch };
}

type ReplacementChange = Pick<WorkshopDraftReplacementEntry, 'type' | 'target'> & WorkshopEntryEdits<WorkshopEntryPatch> & Readonly<{
  original: DraftReplacementOriginal;
}>;

export function requireReplacementEvaluation(input: ReplacementChange, assetIds: ReadonlySet<string>) {
  const { original, type } = input;
  if (original.kind !== type) {
    throw new WorkshopAuthoringError(
      'REPLACEMENT_TARGET_INVALID',
      'The replacement target is not an entry of the requested type',
      { check: { reason: 'replacement_target_kind', expected: { kind: type }, observed: { kind: original.kind } } },
    );
  }
  const evaluated = evaluateDraftReplacement({ ...input, assetIds });
  if (!evaluated.ok) {
    const { failure } = evaluated;
    throw new WorkshopAuthoringError(
      'REPLACEMENT_PATCH_INVALID',
      'The replacement patch does not apply to the original entry',
      {
        check: {
          reason: `replacement_${failure.reason.replaceAll('-', '_')}`,
          expected: {},
          observed: {
            ...('operationIndex' in failure ? { operationIndex: failure.operationIndex } : {}),
            ...('pointer' in failure ? { pointer: failure.pointer } : {}),
            ...('issues' in failure ? { issues: failure.issues.length, pointer: failure.issues[0]?.pointer ?? null } : {}),
          },
        },
      },
    );
  }
  return evaluated.content;
}

function storedReplacement(input: ReplacementChange | PatchReference, draft: ReadonlyAuthoringDraftData) {
  if ('source' in input) return input;
  if (!isWorkshopEntityEntryKind(input.type)) {
    throw new WorkshopAuthoringError('ENTRY_CONTENT_RESOURCE_REQUIRED', 'A resource replacement requires a prepared patch');
  }
  requireReplacementEvaluation(input, new Set(Object.keys(draft.assets)));
  return entityReplacement(input.type, input.target, input);
}

/**
 * Adds a replacement of an existing entry. It has no ordering slot, local ID,
 * name or switch of its own: its target keeps its owner's placement.
 */
export function createDraftReplacement(
  current: ReadonlyAuthoringDraftData,
  input: ReplacementChange | PatchReference,
  identities: Readonly<{ entryId: () => string }>,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const entry = storedReplacement(input, current);
  return Object.freeze({
    entryId,
    draft: { ...current, entries: { ...current.entries, [entryId]: entry } },
  });
}

/** Replaces the patch of an existing replacement; its type and target never change. */
export function updateDraftReplacement(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  input: ReplacementChange | PatchReference,
): ReadonlyAuthoringDraftData {
  const entry = current.entries[entryId];
  if (!entry) throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  if (!isWorkshopReplacementEntry(entry)) {
    throw new WorkshopAuthoringError('ENTRY_CONVERSION_INVALID', 'An addition never becomes a replacement');
  }
  if (input.type !== entry.type || !canonicalJsonEquals(entry.target, input.target)) {
    throw new WorkshopAuthoringError(
      'REPLACEMENT_TARGET_INVALID',
      'A replacement keeps its target; replace another entry with a new replacement',
      { check: { reason: 'replacement_target_changed', expected: {}, observed: {} } },
    );
  }
  if ('source' in entry && 'source' in input && entry.source.blobId === input.source.blobId) return current;
  const next = storedReplacement(input, current);
  if (canonicalJsonEquals(entry, next)) return current;
  return { ...current, entries: { ...current.entries, [entryId]: next } };
}
