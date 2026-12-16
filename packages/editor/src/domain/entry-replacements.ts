import semver from 'semver';
import { z } from 'zod';

import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntryKindSchemaAt,
  authoredPatchImageFailure,
  workshopPatchedEntryContentSchemaAt,
  type WorkshopDraftReplacementEntry,
} from '@daoyuan/domain/entry-content';
import {
  isWorkshopEntityEntry,
  isWorkshopReplacementEntry,
  workshopEntryDefaultEnabled,
  workshopEntryDefaultPointer,
  workshopEntryIdentityPointers,
  type WorkshopEntryDefaultSource,
} from '@daoyuan/domain/entry-content/facts';
import type { WorkshopDraftEntry as KindedDraftEntry } from '@daoyuan/domain/entry-content';
import {
  evaluateWorkshopEntryPatch,
  generateWorkshopEntryPatch,
  parseWorkshopEntryPatchPointer,
  readWorkshopEntryPatchSlot,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  WORKSHOP_ENTRY_PATCH_MISSING,
  workshopEntryPatchOperationSchema,
  workshopEntryPatchTargetSchema,
  type WorkshopEntryPatchFailure,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import type { AuthoringDraftEntry, ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { canonicalJsonEquals } from '@daoyuan/schema/canonical-json';
import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';

import { WorkshopAuthoringError, workshopDraftIdSchema } from './contracts';
import { requireWorkshopAuthoringEntrySize } from './section-size';

/** The entry kinds of the current entry-content version. */
type WorkshopEntryKind = KindedDraftEntry['type'];

/**
 * Replacement commands V1 create and update `{ type, operation: 'replace',
 * target, patch }` entries of entry-content 4. The server reads the exact
 * original the author edited (`ownerVersion`) and checks the patch against it
 * before the Draft changes; entry IDs stay server-generated. Independent of
 * the entry commands, whose bodies are additions.
 */
export const WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION = 1 as const;

/** An incomplete Draft may hold a replacement the author has not edited yet. */
const draftReplacementPatchSchema = z.array(workshopEntryPatchOperationSchema)
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.operations);

const replacementMutationShape = {
  expectedRevision: z.number().int().nonnegative().safe(),
  contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  /** The exact version of the target's owner whose original the patch was generated from. */
  ownerVersion: packageVersionSchema,
  patch: draftReplacementPatchSchema,
} as const;

const createDraftReplacementDataShape = {
  ...replacementMutationShape,
  type: workshopEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  target: workshopEntryPatchTargetSchema,
} as const;

export const createDraftReplacementBodySchemaV1 = createEnvelopeSchema(
  WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
  z.object(createDraftReplacementDataShape),
);
export const createDraftReplacementCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
  z.object({ ...createDraftReplacementDataShape, draftId: workshopDraftIdSchema }),
);

/**
 * An update keeps the replacement's type and target; only its patch changes.
 * It restates the stored target, which the server checks, so the original is
 * read without first reading the Draft.
 */
const updateDraftReplacementDataShape = {
  ...replacementMutationShape,
  target: workshopEntryPatchTargetSchema,
} as const;
export const updateDraftReplacementBodySchemaV1 = createEnvelopeSchema(
  WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
  z.object(updateDraftReplacementDataShape),
);
export const updateDraftReplacementCommandSchemaV1 = createEnvelopeSchema(
  WORKSHOP_REPLACEMENT_COMMAND_SCHEMA_VERSION,
  z.object({ ...updateDraftReplacementDataShape, draftId: workshopDraftIdSchema, entryId: entryIdSchema }),
);

export type CreateDraftReplacementCommandV1 = z.infer<typeof createDraftReplacementCommandSchemaV1>;
export type UpdateDraftReplacementCommandV1 = z.infer<typeof updateDraftReplacementCommandSchemaV1>;

/** The exact original of a target at one owner version, as normalized Entry Content of its kind. */
export type DraftReplacementOriginal = Readonly<{
  kind: WorkshopEntryKind;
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
  | Readonly<{ ok: true; content: WorkshopEntryPatchJson }>
  | Readonly<{ ok: false; failure: DraftReplacementFailure }>;

type PatchObject = Readonly<{ [key: string]: WorkshopEntryPatchJson }>;

function isPatchObject(value: WorkshopEntryPatchJson | typeof WORKSHOP_ENTRY_PATCH_MISSING): value is PatchObject {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Evaluates a Draft replacement on its own copy of the exact original: the
 * patch must apply in document order, keep the target's identifying fields
 * and leave content its kind admits before publication resolves the Draft's
 * new images. Authoring, the editor form and the Agent tools share it.
 */
export function evaluateDraftReplacement(input: Readonly<{
  original: DraftReplacementOriginal;
  patch: readonly WorkshopEntryPatchOperation[];
  /** The Draft's own assets, which new images may name. */
  assetIds: ReadonlySet<string>;
}>): DraftReplacementEvaluation {
  const { kind, content: original } = input.original;
  const evaluated = evaluateWorkshopEntryPatch({
    original,
    patch: input.patch,
    identityPointers: workshopEntryIdentityPointers(kind),
    contentSchema: workshopPatchedEntryContentSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION, kind, 'authored'),
  });
  if (!evaluated.ok) return evaluated;
  if (isWorkshopEntityEntry({ type: kind })) {
    const failure = authoredPatchImageFailure(original, evaluated.content, input.patch, input.assetIds);
    if (failure !== null) return { ok: false, failure };
  }
  return evaluated;
}

/** The patch that turns the original into the author's edited form; authors never write patch syntax. */
export function draftReplacementPatch(
  original: DraftReplacementOriginal,
  edited: WorkshopEntryPatchJson,
): WorkshopEntryPatchOperation[] {
  return generateWorkshopEntryPatch(original.content, withReplacementIdentity(original, edited));
}

function withSlot(
  document: WorkshopEntryPatchJson,
  tokens: readonly string[],
  value: WorkshopEntryPatchJson | typeof WORKSHOP_ENTRY_PATCH_MISSING,
): WorkshopEntryPatchJson {
  const [head, ...rest] = tokens;
  if (head === undefined) return value === WORKSHOP_ENTRY_PATCH_MISSING ? document : value;
  if (!isPatchObject(document)) return document;
  if (rest.length === 0) {
    const { [head]: _removed, ...others } = document;
    return value === WORKSHOP_ENTRY_PATCH_MISSING ? others : { ...others, [head]: value };
  }
  const child = document[head];
  if (child === undefined) return document;
  return { ...document, [head]: withSlot(child, rest, value) };
}

/**
 * The edited form with the target's identifying fields restored from the
 * original: the editor locks them, so an edit never reaches them.
 */
export function withReplacementIdentity(
  original: DraftReplacementOriginal,
  edited: WorkshopEntryPatchJson,
): WorkshopEntryPatchJson {
  let restored = edited;
  for (const pointer of workshopEntryIdentityPointers(original.kind)) {
    const tokens = parseWorkshopEntryPatchPointer(pointer) ?? [];
    restored = withSlot(restored, tokens, readWorkshopEntryPatchSlot(original.content, pointer));
  }
  return restored;
}

/** The effective default switch of a replacement's edited form. */
export function replacementDefaultEnabled(kind: WorkshopEntryKind, content: WorkshopEntryPatchJson): boolean {
  return workshopEntryDefaultEnabled({ type: kind, operation: 'add', content } as unknown as WorkshopEntryDefaultSource);
}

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
  const pointer = workshopEntryDefaultPointer(kind);
  const current = readWorkshopEntryPatchSlot(content, pointer);
  return withSlot(content, parseWorkshopEntryPatchPointer(pointer) ?? [], current !== true);
}

/**
 * The owner version a replacement reopens at: the highest available version
 * the Draft's direct dependency on the owner admits, or the latest available
 * when the Draft states none or none satisfies it. `availableVersions` is the
 * Registry's page, highest first.
 */
export function replacementOwnerVersion(
  availableVersions: readonly string[],
  declaredRange: string | undefined,
): string | null {
  if (declaredRange !== undefined && semver.validRange(declaredRange) !== null) {
    const satisfying = availableVersions.find((version) => semver.satisfies(version, declaredRange));
    if (satisfying !== undefined) return satisfying;
  }
  return availableVersions[0] ?? null;
}

function requireEvaluation(
  original: DraftReplacementOriginal,
  type: WorkshopEntryKind,
  patch: readonly WorkshopEntryPatchOperation[],
  draft: ReadonlyAuthoringDraftData,
): void {
  if (original.kind !== type) {
    throw new WorkshopAuthoringError(
      'REPLACEMENT_TARGET_INVALID',
      'The replacement target is not an entry of the requested type',
      { check: { reason: 'replacement_target_kind', expected: { kind: type }, observed: { kind: original.kind } } },
    );
  }
  const evaluated = evaluateDraftReplacement({ original, patch, assetIds: new Set(Object.keys(draft.assets)) });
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
}

/**
 * Adds a replacement of an existing entry. It has no ordering slot, local ID,
 * name or switch of its own: its target keeps its owner's placement.
 */
export function createDraftReplacement(
  current: ReadonlyAuthoringDraftData,
  input: Readonly<{
    type: WorkshopEntryKind;
    target: WorkshopEntryPatchTarget;
    patch: readonly WorkshopEntryPatchOperation[];
    original: DraftReplacementOriginal;
  }>,
  identities: Readonly<{ entryId: () => string }>,
): Readonly<{ draft: ReadonlyAuthoringDraftData; entryId: string }> {
  requireEvaluation(input.original, input.type, input.patch, current);
  const entryId = entryIdSchema.parse(identities.entryId());
  if (entryId in current.entries) {
    throw new WorkshopAuthoringError('ENTRY_IDENTITY_CHANGED', 'Entry identity already exists');
  }
  const entry = {
    type: input.type,
    operation: 'replace',
    target: { packageId: input.target.packageId, entryId: input.target.entryId },
    patch: [...input.patch],
  } as WorkshopDraftReplacementEntry;
  requireWorkshopAuthoringEntrySize(entry);
  return Object.freeze({
    entryId,
    draft: { ...current, entries: { ...current.entries, [entryId]: entry as AuthoringDraftEntry } },
  });
}

/** Replaces the patch of an existing replacement; its type and target never change. */
export function updateDraftReplacement(
  current: ReadonlyAuthoringDraftData,
  entryId: string,
  input: Readonly<{
    /** The target the command restates; it must be the stored one. */
    target: WorkshopEntryPatchTarget;
    patch: readonly WorkshopEntryPatchOperation[];
    original: DraftReplacementOriginal;
  }>,
): ReadonlyAuthoringDraftData {
  const entry = current.entries[entryId];
  if (!entry) throw new WorkshopAuthoringError('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  if (!isWorkshopReplacementEntry(entry)) {
    throw new WorkshopAuthoringError('ENTRY_CONVERSION_INVALID', 'An addition never becomes a replacement');
  }
  if (!canonicalJsonEquals(entry.target, input.target)) {
    throw new WorkshopAuthoringError(
      'REPLACEMENT_TARGET_INVALID',
      'A replacement keeps its target; replace another entry with a new replacement',
      { check: { reason: 'replacement_target_changed', expected: {}, observed: {} } },
    );
  }
  requireEvaluation(input.original, entry.type, input.patch, current);
  if (canonicalJsonEquals(entry.patch, input.patch)) return current;
  const next = { ...entry, patch: [...input.patch] } as WorkshopDraftReplacementEntry;
  requireWorkshopAuthoringEntrySize(next);
  return { ...current, entries: { ...current.entries, [entryId]: next as AuthoringDraftEntry } };
}
