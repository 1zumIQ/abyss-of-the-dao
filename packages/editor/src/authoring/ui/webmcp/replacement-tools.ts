'use client';
import { z } from 'zod';

import {
  draftReplacementPatch,
  evaluateDraftReplacement,
  type DraftReplacementOriginal,
} from '@daoyuan/editor/domain/entry-replacements';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import {
  workshopEntryPatchOperationSchema,
  workshopEntryPatchTargetSchema,
  WORKSHOP_ENTRY_PATCH_LIMITS,
  type WorkshopEntryPatchJson,
  type WorkshopEntryPatchOperation,
  type WorkshopEntryPatchTarget,
} from '@daoyuan/domain/entry-patch';
import { packageVersionSchema } from '@daoyuan/domain/mod-content/manifest';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import {
  abortableRead,
  currentBindingFor,
  entryEditorPath,
  expectedDraftRevisionSchema,
  requireCurrentDraftRevision,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolRuntime,
} from './draft-tool-runtime';

const ownerIdSchema = workshopEntryPatchTargetSchema.shape.packageId
  .describe("daoyuan.core for a built-in entry, or the package ID of a published MOD/DLC. Find it with search_registry_targets.");
const ownerVersionSchema = packageVersionSchema
  .describe("Exact owner version whose original the change is made against, from search_registry_targets availableVersions.");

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

const editedSchema = z.json().describe(
  "The complete edited content of the target, in the shape view=replacement returns as original. Identifying fields (names, Worldbook UID and comment, Regex ID and script name) keep the original's values. New images name this draft's assets by assetId.",
);
/** RFC 6902 operations as a tool contract states them; the signed operation schema checks them on use. */
const pointerInputSchema = z.string().describe("JSON Pointer into the original entry content.");
const patchOperationInputSchema = z.discriminatedUnion('op', [
  z.strictObject({ op: z.literal('add'), path: pointerInputSchema, value: z.json() }),
  z.strictObject({ op: z.literal('remove'), path: pointerInputSchema }),
  z.strictObject({ op: z.literal('replace'), path: pointerInputSchema, value: z.json() }),
  z.strictObject({ op: z.literal('move'), from: pointerInputSchema, path: pointerInputSchema }),
  z.strictObject({ op: z.literal('copy'), from: pointerInputSchema, path: pointerInputSchema }),
  z.strictObject({ op: z.literal('test'), path: pointerInputSchema, value: z.json() }),
]);
const patchSchema = z.array(patchOperationInputSchema)
  .max(WORKSHOP_ENTRY_PATCH_LIMITS.operations)
  .describe("An explicit RFC 6902 patch against the original, instead of edited.");
const checkedPatchSchema = z.array(workshopEntryPatchOperationSchema).max(WORKSHOP_ENTRY_PATCH_LIMITS.operations);

function checkedPatch(patch: unknown): WorkshopEntryPatchOperation[] {
  const parsed = checkedPatchSchema.safeParse(patch);
  if (!parsed.success) {
    throw new WorkshopWebMcpError(
      'REPLACEMENT_PATCH_INVALID',
      "The patch is not a valid RFC 6902 patch: use JSON Pointers and strict JSON values.",
      { issues: parsed.error.issues.slice(0, 10).map(({ path, message }) => ({ path, message })) },
    );
  }
  return parsed.data;
}

function oneChange<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.strictObject({ ...shape, edited: editedSchema.optional(), patch: patchSchema.optional() })
    .refine((input) => !('edited' in input && input.edited !== undefined && 'patch' in input && input.patch !== undefined), {
      message: 'Give edited or patch, not both',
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

export type ReplacementInspectInput = z.infer<typeof replacementInspectViews[number]>;
export type ReplacementManageInput = z.infer<typeof replacementManageActions[number]>;

/** The Draft's own assets, which new images may name; the server checks the same set. */
const readAssetIds = Effect.fn('editor.webmcp.read-replacement-assets')(function* (
  runtime: DraftToolRuntime,
  signal: AbortSignal,
) {
  const loaded = yield* abortableRead(runtime.api.getAssets(runtime.draftId), signal);
  return new Set(loaded.assets.map(({ assetId }) => assetId));
});

const readOriginal = Effect.fn('editor.webmcp.read-replacement-original')(function* (
  runtime: DraftToolRuntime,
  target: WorkshopEntryPatchTarget,
  ownerVersion: string,
  signal: AbortSignal,
) {
  return yield* abortableRead(runtime.api.getReplacementOriginal(runtime.draftId, target, ownerVersion), signal);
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
  original: DraftReplacementOriginal,
  patch: readonly WorkshopEntryPatchOperation[],
  assetIds: ReadonlySet<string>,
): WorkshopEntryPatchJson {
  const evaluated = evaluateDraftReplacement({ original, patch, assetIds });
  if (!evaluated.ok) {
    throw new WorkshopWebMcpError(
      'REPLACEMENT_PATCH_INVALID',
      "The change does not apply to the original entry. Check the returned failure, keep identifying fields unchanged and name only this draft's assets in new images.",
      { failure: evaluated.failure },
    );
  }
  return evaluated.content;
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
      runtime.api.listReplacementTargets(runtime.draftId, input.ownerId, input.ownerVersion),
      signal,
    );
    return { view: input.view, ...listed };
  }
  const stored = yield* readStoredReplacement(runtime, input.entryId, signal);
  const original = yield* readOriginal(runtime, stored.entry.target, input.ownerVersion, signal);
  const evaluated = evaluateDraftReplacement({
    original,
    patch: stored.entry.patch,
    assetIds: yield* readAssetIds(runtime, signal),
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
    patch: stored.entry.patch,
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
  const target = stored?.entry.target ?? (input as Extract<ReplacementManageInput, { action: 'create_replacement' }>).target;
  const original = yield* readOriginal(runtime, target, input.ownerVersion, signal);
  const patch = input.patch !== undefined ? checkedPatch(input.patch) : (input.edited === undefined
    ? stored?.entry.patch ?? []
    : draftReplacementPatch(original, input.edited as WorkshopEntryPatchJson));
  requireApplicable(original, patch, yield* readAssetIds(runtime, signal));
  const missing = yield* ownerDependencyMissing(runtime, target.packageId, signal);
  throwIfAborted(signal);
  if (input.action === 'create_replacement') {
    const result = yield* awaitPort(structural(
      runtime,
      'create_draft_replacement',
      input.expectedRevision,
      (expectedRevision) => runtime.api.createReplacement({
        draftId: runtime.draftId,
        expectedRevision,
        type: original.kind,
        target,
        ownerVersion: input.ownerVersion,
        patch,
      }),
      ['entries'],
    ));
    return {
      action: input.action,
      entryId: result.entryId,
      operation: 'replace' as const,
      target,
      ownerVersion: input.ownerVersion,
      patchOperations: patch.length,
      revision: result.revision,
      changed: result.changed,
      ownerDependencyMissing: missing,
      editorPath: entryEditorPath(runtime.draftId, result.entryId),
    };
  }
  const binding = currentBindingFor(runtime, 'entry', input.entryId);
  const result = yield* awaitPort(structural(
    runtime,
    'update_draft_replacement',
    input.expectedRevision,
    (expectedRevision) => runtime.api.updateReplacement({
      draftId: runtime.draftId,
      entryId: input.entryId,
      expectedRevision,
      target,
      ownerVersion: input.ownerVersion,
      patch,
    }),
    ['entries', ...(binding ? [binding.sectionId] : [])],
  ));
  return {
    action: input.action,
    entryId: input.entryId,
    operation: 'replace' as const,
    target,
    ownerVersion: input.ownerVersion,
    patchOperations: patch.length,
    revision: result.revision,
    changed: result.changed,
    ownerDependencyMissing: missing,
    editorPath: entryEditorPath(runtime.draftId, input.entryId),
  };
});
