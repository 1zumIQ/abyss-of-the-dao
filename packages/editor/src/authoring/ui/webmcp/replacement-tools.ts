'use client';
import * as z from 'zod';

import {
  workshopReplacementOriginalSchemaV1,
  workshopReplacementTargetListSchemaV1,
} from '@daoyuan/editor/authoring/domain';
import { draftReplacementEntry, evaluateDraftReplacement, type DraftReplacementFailure } from '@daoyuan/editor/domain/entry-replacements';
import type { ReplacementOriginal } from '@daoyuan/domain/submission/content';
import { replacementImagePatch } from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import {
  generateWorkshopEntryEdits,
  workshopEntryEdits,
  workshopDraftEntryPatchSchema,
  workshopTextPatchSchema,
  workshopEntryPatchToolOperationSchema,
  workshopEntryPatchTargetSchema,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  WORKSHOP_TEXT_POINTER,
  type WorkshopEntryPatchJson,
  type WorkshopEntryEdits,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  abortableRead,
  currentBindingFor,
  draftRevisionSchema,
  entryEditorPath,
  entrySectionId,
  expectedDraftRevisionSchema,
  requireCurrentDraftRevision,
  savedChange,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolRuntime,
} from './draft-tool-runtime';

const ownerIdSchema = workshopEntryPatchTargetSchema.shape.packageId
  .describe("daoyuan.core for a built-in entry, or the package ID of a published MOD/DLC. Find it with list_targets.");
const ownerVersionSchema = packageVersionSchema
  .describe("Exact owner version whose original the change is made against, from list_targets availableVersions.");

/** Inspect views: the entries an owner version offers, and one replacement with its original and result. */
export const replacementInspectViews = [
  z.strictObject({
    view: z.literal('replacement_targets').describe(
      "Entries of one exact version of DaoYuan Core or a published work that a replacement can change in place.",
    ),
    ownerId: ownerIdSchema,
    ownerVersion: ownerVersionSchema,
  }),
  z.strictObject({
    view: z.literal('replacement').describe(
      "One replacement entry: its target, the exact original at an owner version, its patch and the edited result.",
    ),
    entryId: entryIdSchema.describe("ID of the replacement entry, available from view=entries (operation=replace)."),
    ownerVersion: ownerVersionSchema,
  }),
] as const;

const patchFailureSchema = z.custom<DraftReplacementFailure>().describe("Why the patch does not apply: a reason and where it points.");

/** What the replacement views answer. */
export const replacementInspectResults = [
  z.object({ view: z.literal('replacement_targets'), ...workshopReplacementTargetListSchemaV1.shape }),
  z.object({
    view: z.literal('replacement'),
    entryId: entryIdSchema,
    revision: draftRevisionSchema,
    type: workshopReplacementOriginalSchemaV1.shape.kind,
    operation: z.literal('replace'),
    target: workshopEntryPatchTargetSchema,
    ownerVersion: packageVersionSchema,
    original: workshopReplacementOriginalSchemaV1.shape.content,
    patch: workshopDraftEntryPatchSchema.optional(),
    textPatch: workshopTextPatchSchema.optional(),
    edited: workshopReplacementOriginalSchemaV1.shape.content.optional(),
    failure: patchFailureSchema.optional(),
  }),
] as const;

const editedSchema = z.json().describe(
  "The complete edited content of the target, in the shape view=replacement returns as original. Worldbook and Character body changes become textPatch hunks. Use an explicit JSON patch to replace the whole body. Identifying fields (names, Worldbook UID and comment, Regex ID and script name) keep the original's values. New images name this draft's assets by assetId.",
);
const patchSchema = z.array(workshopEntryPatchToolOperationSchema)
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.operations)
  .describe("An RFC 6902 patch against the original. Supply all explicit edits together to replace the stored declaration.");

function oneChange<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.strictObject({
    ...shape,
    edited: editedSchema.optional(),
    patch: patchSchema.optional(),
    textPatch: workshopTextPatchSchema.optional().describe(
      'Exact Unified Diff hunks for ' + WORKSHOP_TEXT_POINTER + ', without file headers. JSON Patch must preserve the body.',
    ),
  }).refine(input => !('edited' in input && ('patch' in input || 'textPatch' in input)), {
    message: 'Give edited or explicit patches, not both',
  });
}

/** manage_entries actions that create and update replacements. */
export const replacementManageActions = [
  oneChange({
    action: z.literal('create_replacement'),
    expectedRevision: expectedDraftRevisionSchema,
    target: workshopEntryPatchTargetSchema.describe(
      "The entry to change in place: its owner (daoyuan.core or a package ID) and the owner's entry ID, from inspect_draft view=replacement_targets.",
    ),
    ownerVersion: ownerVersionSchema,
  }),
  oneChange({
    action: z.literal('update_replacement'),
    expectedRevision: expectedDraftRevisionSchema,
    entryId: entryIdSchema.describe("ID of the replacement entry, available from inspect_draft (view=entries)."),
    ownerVersion: ownerVersionSchema,
  }),
] as const;

/** What the replacement actions answer. */
export const managedReplacementSchema = savedChange(['create_replacement', 'update_replacement'], {
  entryId: entryIdSchema,
  operation: z.literal('replace'),
  target: workshopEntryPatchTargetSchema,
  ownerVersion: packageVersionSchema,
  patchOperations: z.number(),
  hasTextPatch: z.boolean().optional(),
  ownerDependencyMissing: z.boolean().describe("Whether the work still needs a direct dependency on the target's owner."),
});

export type ReplacementInspectInput = z.infer<typeof replacementInspectViews[number]>;
export type ReplacementManageInput = z.infer<typeof replacementManageActions[number]>;

/**
 * The Draft's own assets, which new images may name; the server checks the
 * same set. Only a patch that can carry images needs the network read.
 */
const readAssetIds = Effect.fn('editor.webmcp.read-replacement-assets')(function* (
  runtime: DraftToolRuntime,
  signal: AbortSignal,
  original: ReplacementOriginal,
  edits: WorkshopEntryEdits,
) {
  if (!replacementImagePatch(original.kind, edits)) return new Set<string>();
  const loaded = yield* abortableRead(runtime.api.getAssets(runtime.draftId), signal);
  return new Set(loaded.assets.map(({ assetId }) => assetId));
});

const readOriginal = Effect.fn('editor.webmcp.read-replacement-original')(function* (
  runtime: DraftToolRuntime,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
  signal: AbortSignal,
) {
  return yield* abortableRead(runtime.api.getReplacementOriginal(target, ownerVersion), signal);
});

const readStoredReplacement = Effect.fn('editor.webmcp.read-replacement')(function* (
  runtime: DraftToolRuntime,
  entryId: string,
  signal: AbortSignal,
) {
  const loaded = yield* abortableRead(runtime.api.getEntry(runtime.draftId, entryId), signal);
  if (!isWorkshopReplacementEntry(loaded.entry)) {
    throw new WorkshopWebMcpError(
      'ENTRY_NOT_REPLACEMENT',
      "This entry adds content of its own. Edit it in its section or with its own actions; only replacements change another entry in place.",
    );
  }
  return { revision: requireCurrentDraftRevision(runtime, loaded.revision), entry: loaded.entry };
});

function requireApplicable(
  original: ReplacementOriginal,
  edits: WorkshopEntryEdits,
  assetIds: ReadonlySet<string>,
): void {
  const evaluated = evaluateDraftReplacement({ original, ...edits, assetIds });
  if (!evaluated.ok) {
    throw new WorkshopWebMcpError(
      'REPLACEMENT_PATCH_INVALID',
      "The change does not apply to the original entry. Check the returned failure, keep identifying fields unchanged and name only this draft's assets in new images.",
      { failure: evaluated.failure },
    );
  }
}

const ownerDependencyMissing = Effect.fn('editor.webmcp.replacement-owner-dependency')(function* (
  runtime: DraftToolRuntime,
  ownerId: string,
  signal: AbortSignal,
) {
  const relations = yield* abortableRead(runtime.api.getRelationsSection(runtime.draftId), signal);
  return !Object.hasOwn(relations.dependencies, ownerId);
});

export const inspectReplacement = Effect.fn('editor.webmcp.inspect-replacement')(function* (
  runtime: DraftToolRuntime,
  input: ReplacementInspectInput,
  signal: AbortSignal,
) {
  if (input.view === 'replacement_targets') {
    const listed = yield* abortableRead(
      runtime.api.listReplacementTargets(input.ownerId, input.ownerVersion),
      signal,
    );
    return { view: input.view, ...listed };
  }
  const stored = yield* readStoredReplacement(runtime, input.entryId, signal);
  const original = yield* readOriginal(runtime, stored.entry.target, input.ownerVersion, signal);
  const edits = workshopEntryEdits(stored.entry);
  const evaluated = evaluateDraftReplacement({
    original,
    ...edits,
    assetIds: yield* readAssetIds(runtime, signal, original, edits),
  });
  return {
    view: input.view,
    entryId: input.entryId,
    revision: stored.revision,
    type: stored.entry.type,
    operation: stored.entry.operation,
    target: stored.entry.target,
    ownerVersion: original.ownerVersion,
    original: original.content,
    ...edits,
    ...(evaluated.ok ? { edited: evaluated.content } : { failure: evaluated.failure }),
  };
});

export const manageReplacement = Effect.fn('editor.webmcp.manage-replacement')(function* (
  runtime: DraftToolRuntime,
  input: ReplacementManageInput,
  signal: AbortSignal,
) {
  throwIfAborted(signal);
  const stored = input.action === 'update_replacement'
    ? yield* readStoredReplacement(runtime, input.entryId, signal)
    : null;
  const target = input.action === 'create_replacement' ? input.target : stored!.entry.target;
  // An explicit update already has its target and patch. The server evaluates
  // both against the exact original before committing the change.
  const original = !stored || input.edited !== undefined
    ? yield* readOriginal(runtime, target, input.ownerVersion, signal)
    : null;
  const edits = input.edited !== undefined
    ? generateWorkshopEntryEdits(original!.content, input.edited as WorkshopEntryPatchJson, input.ownerVersion)
    : workshopEntryEdits(input.patch || input.textPatch ? input : stored?.entry ?? { patch: [] });
  if (original) {
    const assets = yield* readAssetIds(runtime, signal, original, edits);
    requireApplicable(original, edits, assets);
  }
  const missing = yield* ownerDependencyMissing(runtime, target.packageId, signal);
  throwIfAborted(signal);
  const entry = draftReplacementEntry(stored?.entry.type ?? original!.kind, target, edits);
  const command = { draftId: runtime.draftId, ownerVersion: input.ownerVersion, entry };
  const response = (entryId: string, { revision, changed }: { revision: number; changed: boolean }) => ({
    action: input.action,
    entryId,
    operation: entry.operation,
    target,
    ownerVersion: input.ownerVersion,
    patchOperations: edits.patch?.length ?? 0,
    ...(edits.textPatch && { hasTextPatch: true }),
    revision,
    changed,
    ownerDependencyMissing: missing,
    editorPath: entryEditorPath(runtime.draftId, entryId),
  });
  if (input.action === 'create_replacement') {
    const result = yield* awaitPort(structural(
      runtime,
      'create_draft_replacement',
      input.expectedRevision,
      expectedRevision => runtime.api.createEntry({ ...command, expectedRevision }),
      ['entries'],
      signal,
    ));
    return response(result.entryId, result);
  }
  const binding = currentBindingFor(runtime, 'entry', input.entryId);
  const result = yield* awaitPort(structural(
    runtime,
    'update_draft_replacement',
    input.expectedRevision,
    expectedRevision => runtime.api.updateEntry({ ...command, entryId: input.entryId, expectedRevision }),
    ['entries', ...(binding ? [binding.sectionId] : [])],
    signal,
    (sectionId) => sectionId === entrySectionId(input.entryId),
  ));
  return response(input.entryId, result);
});
