'use client';
import type { WebMcpTool } from '@daoyuan/webmcp/registration';
import * as z from 'zod';

import { parseTavernJsonImport } from '@daoyuan/editor/domain/tavern-json-import';
import { draftEntryMetadataNameSchema, tavernJsonImportModeSchemaV1 } from '@daoyuan/editor/domain/entry-mutations';
import { checkDraftEntryEdits, WORKSHOP_ENTRY_EDITS_MAX, type EntryEditIssue } from '@daoyuan/editor/domain/entry-edits';
import { WORKSHOP_ENTRY_PATCH_LIMITS, workshopEntryPatchToolOperationSchema } from '@daoyuan/domain/entry-patch';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopEntityEntryKindSchemaAt,
  workshopEntryKindsAt,
} from '@daoyuan/domain/entry-content';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { isWorkshopEntryResourceKind } from '@daoyuan/domain/entry-content/resource';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';
import * as Effect from 'effect/Effect';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';

import { byOrdering, entryCollectionValue, importExistingEntries } from '../editor/entries/entry-collection';
import {
  createDraftTool,
  currentBindingFor,
  editorPath,
  entryEditorPath,
  entrySectionId,
  expectedDraftRevisionSchema,
  invalidateRemovedTarget,
  savedChange,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolAccess,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readEntries } from './inspect-current-tools';
import { managedReplacementSchema, manageReplacement, replacementManageActions } from './replacement-tools';

const createActionShape = {
  action: z.literal('create'),
  expectedRevision: expectedDraftRevisionSchema,
} as const;
const createEntityActionSchema = z.strictObject({
  ...createActionShape,
  type: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION).describe(
    "Regex and script entries are not created here: the author imports their exported files in the editor.",
  ),
  label: workshopDymodEntityDisplayNameSchemaV1,
});

const importActionSchema = z.strictObject({
  action: z.literal('import'),
  expectedRevision: expectedDraftRevisionSchema,
  mode: tavernJsonImportModeSchemaV1.describe(
    "append adds entries; replace removes all existing draft entries before importing new entries.",
  ),
  tavernJson: z.string().describe(
    "Complete Tavern worldbook JSON text to import. Regex and script files are imported by the author in the editor.",
  ),
});

function updateMetadataActionSchema(scriptEditingEnabled: boolean) {
  return z.strictObject({
    action: z.literal('update_metadata'),
    expectedRevision: expectedDraftRevisionSchema,
    entryId: entryIdSchema.describe(scriptEditingEnabled
      ? "ID of the Regex or script entry, available from inspect_draft (view=entries)."
      : "ID of the Regex entry, available from inspect_draft (view=entries)."),
    name: draftEntryMetadataNameSchema.optional().describe("New entry name."),
    enabled: z.boolean().optional().describe("Whether the entry is enabled by default."),
  });
}

const convertActionSchema = z.strictObject({
  action: z.literal('convert'),
  expectedRevision: expectedDraftRevisionSchema,
  entryId: entryIdSchema.describe("ID of the entry to convert, available from inspect_draft (view=entries)."),
  targetType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION)
    .describe("Target entry type. Conversion is supported between worldbook and character entries only."),
});

type ReorderAction = Readonly<{
  action: 'reorder';
  expectedRevision: z.infer<typeof expectedDraftRevisionSchema>;
}> & Partial<Record<WorkshopEntryOrderingKey, string[]>>;

/**
 * One complete ordering per ordering key of the current entry kinds, described
 * by the kinds it holds. An ordering whose kinds all need script editing is
 * offered only with it.
 */
function reorderActionSchema(scriptEditingEnabled: boolean): z.ZodType<ReorderAction> {
  const kinds = workshopEntryKindsAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION);
  const orderings = WORKSHOP_ENTRY_ORDERING_KEYS.flatMap((key) => {
    const held = kinds.filter((kind) => workshopEntryOrderingKey(kind) === key);
    if (!scriptEditingEnabled && held.every((kind) => editorEntryKind(kind).requiresScriptEditing)) return [];
    const notes = held.flatMap((kind) => editorEntryKind(kind).reorderNote ?? []);
    const description = [`All ${held.join(' and ')} entryIds in the desired order, each exactly once.`, ...notes];
    return [[key, z.array(entryIdSchema).describe(description.join(' '))] as const];
  });
  return z.strictObject({
    action: z.literal('reorder'),
    expectedRevision: expectedDraftRevisionSchema,
    ...Object.fromEntries(orderings),
  }) as z.ZodType<ReorderAction>;
}

const deleteActionSchema = z.strictObject({
  action: z.literal('delete'),
  expectedRevision: expectedDraftRevisionSchema,
  entryId: entryIdSchema.describe("ID of the entry to delete, available from inspect_draft (view=entries)."),
});

const editActionSchema = z.strictObject({
  action: z.literal('edit'),
  expectedRevision: expectedDraftRevisionSchema,
  edits: z.array(z.strictObject({
    entryId: entryIdSchema,
    patch: z.array(workshopEntryPatchToolOperationSchema).min(1).max(WORKSHOP_ENTRY_PATCH_LIMITS.operations).describe(
      "An RFC 6902 patch against the saved entry, with the pointers of read_entries. A test operation first makes the edit depend on the value you read.",
    ),
  })).describe("Entries to change. Worldbook and Character entries change in full; Regex and script entries change /content/name and /content/enabled."),
  deletedEntryIds: z.array(entryIdSchema).describe("Entries to delete with their content. Empty when nothing is deleted."),
}).superRefine(checkDraftEntryEdits).describe(
  `Changes and deletes up to ${WORKSHOP_ENTRY_EDITS_MAX} entries in one save. If one of them cannot change, none does.`,
);

/** Script orderings and metadata are offered only while the Editor offers script editing. */
function manageEntriesInputSchema(scriptEditingEnabled: boolean) {
  return z.union([
    createEntityActionSchema,
    importActionSchema,
    convertActionSchema,
    updateMetadataActionSchema(scriptEditingEnabled),
    reorderActionSchema(scriptEditingEnabled),
    deleteActionSchema,
    editActionSchema,
    ...replacementManageActions,
  ]);
}

const managedEntriesSchema = z.discriminatedUnion('action', [
  savedChange(['create', 'update_metadata', 'delete'], { entryId: entryIdSchema }),
  savedChange(['import'], { mode: tavernJsonImportModeSchemaV1, importedCount: z.number() }),
  savedChange(['convert'], {
    entryId: entryIdSchema,
    targetType: workshopEntityEntryKindSchemaAt(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
  }),
  savedChange(['reorder'], {}),
  savedChange(['edit'], { editedEntryIds: z.array(entryIdSchema), deletedEntryIds: z.array(entryIdSchema) }),
  managedReplacementSchema,
]);

type ManageEntriesInput = z.infer<ReturnType<typeof manageEntriesInputSchema>>;

const manageEntries = Effect.fn('editor.webmcp.manage-entries')(function* (
  runtime: DraftToolRuntime,
  input: ManageEntriesInput,
  scriptEditingEnabled: boolean,
  signal: AbortSignal,
) {
  throwIfAborted(signal);
  switch (input.action) {
    case 'create_replacement':
    case 'update_replacement':
      return yield* manageReplacement(runtime, input, signal);
    case 'create': {
      const result = yield* awaitPort(structural(
        runtime,
        'create_draft_entry',
        input.expectedRevision,
        (expectedRevision) => runtime.api.createEntry({
          draftId: runtime.draftId,
          expectedRevision,
          type: input.type,
          label: input.label,
        }),
        ['entries'],
        signal,
      ));
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        entryId: result.entryId,
        editorPath: entryEditorPath(runtime.draftId, result.entryId),
      };
    }
    case 'import': {
      const entries = yield* readEntries(runtime, signal);
      const preview = parseTavernJsonImport(input.tavernJson, {
        mode: input.mode,
        existingEntries: importExistingEntries(entries.entries),
        scriptEditingEnabled,
      });
      if (preview.entries.some((candidate) => isWorkshopEntryResourceKind(candidate.type))) {
        throw new WorkshopWebMcpError(
          'ENTRY_CONTENT_RESOURCE_REQUIRED',
          "Regex and script entries are uploaded resources. Ask the author to import this file in the editor's entry workspace.",
        );
      }
      if (!preview.canImport) {
        throw new WorkshopWebMcpError(
          'INVALID_TAVERN_IMPORT',
          "This Tavern JSON could not be imported. Check the returned issue list.",
          {
            format: preview.format,
            counts: preview.counts,
            issues: preview.issues,
          },
        );
      }
      throwIfAborted(signal);
      const result = yield* awaitPort(structural(
        runtime,
        'import_draft_entries',
        input.expectedRevision,
        (expectedRevision) => runtime.api.importEntries({
          draftId: runtime.draftId,
          expectedRevision,
          mode: input.mode,
          entries: preview.entries,
        }),
        ['entries'],
        signal,
        input.mode === 'replace' ? (sectionId) => sectionId.startsWith(entrySectionId('')) : undefined,
      ));
      if (input.mode === 'replace') invalidateRemovedTarget(runtime, 'entry');
      return {
        action: input.action,
        mode: input.mode,
        importedCount: preview.entries.length,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'convert': {
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = yield* awaitPort(structural(
        runtime,
        'convert_draft_entry',
        input.expectedRevision,
        (expectedRevision) => runtime.api.convertEntry({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
          targetType: input.targetType,
        }),
        ['entries', ...(binding ? [binding.sectionId] : [])],
        signal,
      ));
      return {
        action: input.action,
        targetType: input.targetType,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: entryEditorPath(runtime.draftId, input.entryId),
      };
    }
    case 'update_metadata': {
      const entry = (yield* readEntries(runtime, signal)).entries.find(({ entryId }) => entryId === input.entryId);
      if (!entry || entry.operation !== 'add' || !isWorkshopEntryResourceKind(entry.type)) {
        throw new WorkshopWebMcpError(
          'ENTRY_NOT_RESOURCE',
          "Only Regex and script entries change metadata here; edit Worldbook and Character entries in their section.",
        );
      }
      if (editorEntryKind(entry.type).requiresScriptEditing && !scriptEditingEnabled) {
        throw new WorkshopWebMcpError('SCRIPT_AUTHORING_UNAVAILABLE', "Script editing is unavailable in this editor.");
      }
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = yield* awaitPort(structural(
        runtime,
        'update_entry_metadata',
        input.expectedRevision,
        (expectedRevision) => runtime.api.updateEntryMetadata({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
          ...(input.name === undefined ? {} : { name: input.name }),
          ...(input.enabled === undefined ? {} : { enabled: input.enabled }),
        }),
        ['entries', ...(binding ? [binding.sectionId] : [])],
        signal,
        (sectionId) => sectionId === entrySectionId(input.entryId),
      ));
      return {
        action: input.action,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: entryEditorPath(runtime.draftId, input.entryId),
      };
    }
    case 'reorder': {
      // Orderings the input omits (scripts without script editing) keep
      // their current order.
      const given: Partial<Record<WorkshopEntryOrderingKey, readonly string[]>> = input;
      const current = entryCollectionValue(WORKSHOP_ENTRY_ORDERING_KEYS.every((key) => given[key] !== undefined)
        ? []
        : (yield* readEntries(runtime, signal)).entries);
      const ordering = byOrdering((key) => given[key] ?? current[key]);
      const result = yield* awaitPort(structural(
        runtime,
        'reorder_draft_entries',
        input.expectedRevision,
        (expectedRevision) => runtime.api.reorderEntries({
          draftId: runtime.draftId,
          expectedRevision,
          ...ordering,
        }),
        ['entries'],
        signal,
        (sectionId) => sectionId === 'entries',
      ));
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'delete': {
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = yield* awaitPort(structural(
        runtime,
        'delete_draft_entry',
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteEntry({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
        }),
        ['entries'],
        signal,
        (sectionId) => sectionId === entrySectionId(input.entryId),
      ));
      if (binding) invalidateRemovedTarget(runtime, 'entry', input.entryId);
      return {
        action: input.action,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'edit': {
      const { edits, deletedEntryIds } = input;
      const editedEntryIds = edits.map(({ entryId }) => entryId);
      const open = editedEntryIds.map((entryId) => currentBindingFor(runtime, 'entry', entryId)).find((binding) => binding !== null);
      const overwritten = new Set([...editedEntryIds, ...deletedEntryIds].map(entrySectionId));
      let issues: readonly EntryEditIssue[] = [];
      const result = yield* awaitPort(structural(
        runtime,
        'edit_draft_entries',
        input.expectedRevision,
        (expectedRevision) => runPromise(
          awaitPort(runtime.api.editEntries({ draftId: runtime.draftId, expectedRevision, edits, deletedEntryIds })).pipe(
            Effect.tap((saved) => Effect.sync(() => { issues = saved.issues; })),
          ),
        ),
        // Nothing was saved when an entry was refused, so every section is current.
        () => (issues.length > 0 ? [] : ['entries', ...(open ? [open.sectionId] : [])]),
        signal,
        (sectionId) => overwritten.has(sectionId),
      ));
      if (issues.length > 0) {
        throw new WorkshopWebMcpError(
          'ENTRY_EDITS_REJECTED',
          "Nothing was saved, because some entries cannot change as asked. Correct the listed entries and send the whole edit again.",
          { committed: false, revision: result.revision, issues },
        );
      }
      for (const entryId of deletedEntryIds) invalidateRemovedTarget(runtime, 'entry', entryId);
      return {
        action: input.action,
        editedEntryIds,
        deletedEntryIds,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
  }
});

export function createEntriesTool(
  runtime: DraftToolRuntime,
  { canEdit, scriptEditingEnabled }: DraftToolAccess,
): WebMcpTool | null {
  if (!canEdit) return null;
  return createDraftTool({
    name: 'daoyuan.workshop.manage_entries',
    title: "Manage draft entries",
    description: scriptEditingEnabled
      ? "Create or import Worldbook and Character entries; change or delete many entries in one save (edit); convert, reorder or delete entries; rename or switch Regex and Tavern Helper script entries (update_metadata); change an existing DaoYuan Core or published entry in place (create_replacement, update_replacement: give its edited content or an explicit patch; the work needs a direct dependency on the entry's owner). Regex/script content is an uploaded resource the author replaces in the editor. Read read_authoring_guide before creating content. Replacement imports replace all entries; deletion removes selected entries and their content. Saves unsaved edits before execution."
      : "Create or import Worldbook and Character entries; change or delete many entries in one save (edit); convert, reorder or delete entries; rename or switch Regex entries (update_metadata); change an existing DaoYuan Core or published entry in place (create_replacement, update_replacement: give its edited content or an explicit patch; the work needs a direct dependency on the entry's owner). Regex content is an uploaded resource the author replaces in the editor. Read read_authoring_guide before creating content. Replacement imports replace all entries; deletion removes selected entries and their content. Saves unsaved edits before execution.",
    inputSchema: manageEntriesInputSchema(scriptEditingEnabled),
    effect: 'consequential',
    dataSchema: managedEntriesSchema,
    failureMessage: "The draft entry action could not be completed.",
    run: (input, signal) => manageEntries(runtime, input, scriptEditingEnabled, signal),
  });
}
