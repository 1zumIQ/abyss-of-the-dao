'use client';
import { createWebMcpTool, type WebMcpTool } from '@daoyuan/webmcp/registration';
import { z } from 'zod';

import {
  parseTavernJsonImport,
  tavernJsonImportModeSchemaV1,
} from '@daoyuan/editor/domain/tavern-json-import';
import {
  entryLabelSchema,
  entryIdSchema,
} from '@daoyuan/domain/mod-content/primitives';
import {
  WORKSHOP_ENTRY_ORDERING_KEYS,
  workshopEntryOrderingKey,
  type WorkshopEntryOrderingKey,
} from '@daoyuan/domain/entry-content/facts';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

import {
  currentBindingFor,
  editorPath,
  entryEditorPath,
  expectedDraftRevisionSchema,
  executeSignal,
  invalidateRemovedTarget,
  mutationToolAnnotations,
  safely,
  structural,
  throwIfAborted,
  WorkshopWebMcpError,
  type DraftToolRuntime,
} from './draft-tool-runtime';
import { readEntries } from './inspect-current-tools';

const createActionShape = {
  action: z.literal('create'),
  expectedRevision: expectedDraftRevisionSchema,
} as const;
const createEntityActionSchema = z.strictObject({
  ...createActionShape,
  type: z.enum(['worldbook', 'character']),
  label: workshopDymodEntityDisplayNameSchemaV1,
});
const createRegexActionSchema = z.strictObject({
  ...createActionShape,
  type: z.literal('regex'),
  label: entryLabelSchema,
});
const createScriptActionSchema = z.strictObject({
  ...createActionShape,
  type: z.literal('script').describe("Tavern Helper script entry. Its code is stored as text and never run by the editor."),
  label: entryLabelSchema,
});

const importActionSchema = z.strictObject({
  action: z.literal('import'),
  expectedRevision: expectedDraftRevisionSchema,
  mode: tavernJsonImportModeSchemaV1.describe(
    "append adds entries; replace removes all existing draft entries before importing new entries.",
  ),
  tavernJson: z.string().describe("Complete Tavern worldbook or Regex JSON text to import."),
});
const importWithScriptsActionSchema = importActionSchema.extend({
  tavernJson: z.string().describe("Complete Tavern worldbook or Regex JSON text, or one Tavern Helper script object, to import."),
});

const convertActionSchema = z.strictObject({
  action: z.literal('convert'),
  expectedRevision: expectedDraftRevisionSchema,
  entryId: entryIdSchema.describe("ID of the entry to convert, available from inspect_draft (view=entries)."),
  targetType: z.enum(['worldbook', 'character'])
    .describe("Target entry type. Conversion is supported between worldbook and character entries only."),
});

const reorderActionSchema = z.strictObject({
  action: z.literal('reorder'),
  expectedRevision: expectedDraftRevisionSchema,
  worldbookOrder: z.array(entryIdSchema)
    .describe("All worldbook and character entryIds in the desired order, each exactly once."),
  regexOrder: z.array(entryIdSchema)
    .describe("All regex entryIds in the desired order, each exactly once."),
});
const reorderWithScriptsActionSchema = reorderActionSchema.extend({
  scriptOrder: z.array(entryIdSchema)
    .describe("All script entryIds in the desired order, each exactly once. This order does not set execution order."),
});

const deleteActionSchema = z.strictObject({
  action: z.literal('delete'),
  expectedRevision: expectedDraftRevisionSchema,
  entryId: entryIdSchema.describe("ID of the entry to delete, available from inspect_draft (view=entries)."),
});

/** Script-specific actions exist only while the Editor offers script editing. */
function manageEntriesInputSchema(scriptEditingEnabled: boolean) {
  return scriptEditingEnabled
    ? z.union([
      createEntityActionSchema,
      createRegexActionSchema,
      createScriptActionSchema,
      importWithScriptsActionSchema,
      convertActionSchema,
      reorderWithScriptsActionSchema,
      deleteActionSchema,
    ])
    : z.union([
      createEntityActionSchema,
      createRegexActionSchema,
      importActionSchema,
      convertActionSchema,
      reorderActionSchema,
      deleteActionSchema,
    ]);
}

type ManageEntriesInput = z.infer<ReturnType<typeof manageEntriesInputSchema>>;

async function manageEntries(
  runtime: DraftToolRuntime,
  input: ManageEntriesInput,
  signal: AbortSignal,
) {
  throwIfAborted(signal);
  switch (input.action) {
    case 'create': {
      const result = await structural(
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
      );
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        entryId: result.entryId,
        editorPath: entryEditorPath(runtime.draftId, result.entryId),
      };
    }
    case 'import': {
      const entries = await readEntries(runtime, signal);
      const preview = parseTavernJsonImport(input.tavernJson, {
        mode: input.mode,
        existingEntries: entries.entries.map((entry) => ({
          type: entry.type,
          localId: entry.localId,
        })),
        scriptEditingEnabled: runtime.scriptEditingEnabled,
      });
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
      const result = await structural(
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
      );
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
      const result = await structural(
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
      );
      return {
        action: input.action,
        targetType: input.targetType,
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
      const current = WORKSHOP_ENTRY_ORDERING_KEYS.every((key) => given[key] !== undefined)
        ? []
        : (await readEntries(runtime, signal)).entries;
      const ordering = Object.fromEntries(WORKSHOP_ENTRY_ORDERING_KEYS.map((key) => [
        key,
        given[key] ?? current
          .filter((entry) => workshopEntryOrderingKey(entry.type) === key)
          .map((entry) => entry.entryId),
      ])) as Record<WorkshopEntryOrderingKey, readonly string[]>;
      const result = await structural(
        runtime,
        'reorder_draft_entries',
        input.expectedRevision,
        (expectedRevision) => runtime.api.reorderEntries({
          draftId: runtime.draftId,
          expectedRevision,
          ...ordering,
        }),
        ['entries'],
      );
      return {
        action: input.action,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
    case 'delete': {
      const binding = currentBindingFor(runtime, 'entry', input.entryId);
      const result = await structural(
        runtime,
        'delete_draft_entry',
        input.expectedRevision,
        (expectedRevision) => runtime.api.deleteEntry({
          draftId: runtime.draftId,
          entryId: input.entryId,
          expectedRevision,
        }),
        ['entries'],
      );
      if (binding) invalidateRemovedTarget(runtime, 'entry', input.entryId);
      return {
        action: input.action,
        entryId: input.entryId,
        revision: result.revision,
        changed: result.changed,
        editorPath: editorPath(runtime.draftId, 'entries'),
      };
    }
  }
}

export function createEntriesTool(runtime: DraftToolRuntime): WebMcpTool | null {
  if (!runtime.mutationToolsEnabled || !runtime.editor.permissions.canEdit) return null;
  return createWebMcpTool({
    name: 'daoyuan.workshop.manage_entries',
    title: "Manage draft entries",
    description: runtime.scriptEditingEnabled
      ? "Create, import, convert, reorder, or delete draft entries, including Tavern Helper script entries. Read read_authoring_guide before creating content. Replacement imports replace all entries; deletion removes selected entries and their content. Saves unsaved edits before execution."
      : "Create, import, convert, reorder, or delete draft entries. Read read_authoring_guide before creating content. Replacement imports replace all entries; deletion removes selected entries and their content. Saves unsaved edits before execution.",
    inputSchema: manageEntriesInputSchema(runtime.scriptEditingEnabled),
    annotations: mutationToolAnnotations(),
    execute: (input, invocation) => safely(
      "The draft entry action could not be completed.",
      () => manageEntries(runtime, input, executeSignal(invocation)),
    ),
  });
}
