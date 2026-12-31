import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

import {
  CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION,
  workshopDraftEntrySchema,
  type WorkshopDraftAddedEntry,
} from '@daoyuan/domain/entry-content';
import { isWorkshopReplacementEntry } from '@daoyuan/domain/entry-content/facts';
import { isWorkshopEntryResourceReference } from '@daoyuan/domain/entry-content/resource';
import {
  evaluateWorkshopEntryPatch,
  workshopEntryPatchSchema,
  type WorkshopEntryPatch,
  type WorkshopEntryPatchJson,
} from '@daoyuan/domain/entry-patch';
import type { AuthoringDraftEntry, ReadonlyAuthoringDraftData } from '@daoyuan/domain/mod-content/draft';
import { entryIdSchema } from '@daoyuan/domain/mod-content/primitives';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';

import {
  draftMutationBodySchemaV1,
  savedAuthoringDraftSchemaV1,
  WorkshopAuthoringError,
  type OnDraft,
} from './contracts';
import {
  deleteDraftEntries,
  draftEntryMetadataNameSchema,
  updateDraftEntry,
  updateDraftEntryMetadata,
  withDerivedEntryFields,
  WorkshopAuthoringEntryCommandSchemaVersion,
} from './entry-mutations';

/** Entries one command may change and delete together. */
export const WORKSHOP_ENTRY_EDITS_MAX = 256;

/** One command changes and deletes a bounded number of entries, and names each of them once. */
export function checkDraftEntryEdits(
  { edits, deletedEntryIds }: Readonly<{ edits: readonly Readonly<{ entryId: string }>[]; deletedEntryIds: readonly string[] }>,
  context: z.RefinementCtx,
): void {
  const entryIds = [...edits.map(({ entryId }) => entryId), ...deletedEntryIds];
  if (entryIds.length < 1 || entryIds.length > WORKSHOP_ENTRY_EDITS_MAX) {
    context.addIssue({ code: 'custom', message: `Change and delete 1 to ${WORKSHOP_ENTRY_EDITS_MAX} entries together` });
  }
  if (new Set(entryIds).size !== entryIds.length) {
    context.addIssue({ code: 'custom', message: 'Name each entry once' });
  }
}

/** `patch` holds JSON Patch operations on the entry as comparisons address it, with its body under `/content`. */
export const editDraftEntriesBodySchema = createEnvelopeSchema(
  WorkshopAuthoringEntryCommandSchemaVersion,
  draftMutationBodySchemaV1.extend({
    contentVersion: z.literal(CURRENT_WORKSHOP_ENTRY_CONTENT_VERSION),
    edits: z.array(z.strictObject({ entryId: entryIdSchema, patch: workshopEntryPatchSchema })),
    deletedEntryIds: z.array(entryIdSchema),
  }).superRefine(checkDraftEntryEdits),
);
export type EditDraftEntriesCommand = OnDraft<typeof editDraftEntriesBodySchema>;

const entryEditIssueSchema = z.object({
  entryId: entryIdSchema,
  code: z.string(),
  /** Where in the entry, when the issue concerns one value. */
  pointer: z.string().nullable(),
  message: z.string(),
});
export type EntryEditIssue = Readonly<z.output<typeof entryEditIssueSchema>>;

/** The saved Draft, or the unchanged one with every reason why nothing was saved. */
export const editedDraftEntriesSchema = savedAuthoringDraftSchemaV1.extend({
  issues: z.array(entryEditIssueSchema),
});
export type EditedDraftEntries = z.output<typeof editedDraftEntriesSchema>;

export type DraftEntryEdits = Readonly<{
  edits: readonly Readonly<{ entryId: string; patch: WorkshopEntryPatch }>[];
  deletedEntryIds: readonly string[];
}>;

/** What a Regex or script entry changes without a new upload, addressed as comparisons do. */
const draftEntryMetadataSchema = z.strictObject({
  type: z.string(),
  operation: z.literal('add'),
  content: z.strictObject({ name: draftEntryMetadataNameSchema, enabled: z.boolean() }),
});

/**
 * One patched entry, or why it cannot change. The entry's own update rule
 * decides what may change: the whole body of a Worldbook or Character
 * addition, and the name and default switch of a Regex or script. A
 * replacement changes against its original, which this command does not read.
 */
function editEntry(
  current: ReadonlyAuthoringDraftData,
  { entryId, patch }: DraftEntryEdits['edits'][number],
  scriptAuthoringEnabled: boolean,
): Readonly<{ entry: AuthoringDraftEntry }> | Readonly<{ issues: readonly EntryEditIssue[] }> {
  const refused = (code: string, message: string, pointer: string | null = null) => (
    { issues: [{ entryId, code, pointer, message }] }
  );
  const entry = current.entries[entryId];
  if (!entry) return refused('ENTRY_NOT_FOUND', 'The Draft entry does not exist');
  if (isWorkshopReplacementEntry(entry)) {
    return refused('ENTRY_CONVERSION_INVALID', 'A replacement changes with update_replacement');
  }
  // The update rules copy the entries of the Draft they are given, so they get this one alone.
  const alone = { ...current, entries: { [entryId]: entry } };
  const apply = <Schema extends z.ZodType>(
    original: WorkshopEntryPatchJson,
    contentSchema: Schema,
    update: (content: z.input<Schema>) => ReadonlyAuthoringDraftData,
  ) => {
    const evaluated = evaluateWorkshopEntryPatch({ original, patch, identityPointers: ['/type', '/operation'], contentSchema });
    if (evaluated.ok) {
      try {
        return { entry: update(evaluated.content).entries[entryId]! };
      } catch (error) {
        if (error instanceof WorkshopAuthoringError) return refused(error.code, error.message);
        throw error;
      }
    }
    const { failure } = evaluated;
    if ('issues' in failure) {
      return { issues: failure.issues.map(({ pointer, message }) => ({ entryId, code: 'ENTRY_CONTENT_INVALID', pointer, message })) };
    }
    return refused('ENTRY_PATCH_FAILED', 'message' in failure ? failure.message : failure.reason, failure.pointer);
  };
  if (isWorkshopEntryResourceReference(entry)) {
    if (editorEntryKind(entry.type).requiresScriptEditing && !scriptAuthoringEnabled) {
      return refused('SCRIPT_AUTHORING_UNAVAILABLE', 'Script authoring is not available');
    }
    const { type, operation, name, enabled } = entry;
    return apply({ type, operation, content: { name, enabled } }, draftEntryMetadataSchema, ({ content }) => (
      updateDraftEntryMetadata(alone, entryId, content)
    ));
  }
  // The operation cannot change, so the patched entry is still an addition.
  return apply(entry, workshopDraftEntrySchema, (next) => (
    updateDraftEntry(alone, entryId, withDerivedEntryFields(next as WorkshopDraftAddedEntry))
  ));
}

/** Changes and deletes the named entries together. One entry that cannot change leaves all of them as they are. */
export function editDraftEntries(
  current: ReadonlyAuthoringDraftData,
  { edits, deletedEntryIds }: DraftEntryEdits,
  options: Readonly<{ scriptAuthoringEnabled: boolean }>,
): Readonly<{ draft: ReadonlyAuthoringDraftData; issues: readonly EntryEditIssue[] }> {
  const changed: Record<string, AuthoringDraftEntry> = {};
  const issues: EntryEditIssue[] = [];
  for (const edit of edits) {
    const result = editEntry(current, edit, options.scriptAuthoringEnabled);
    if ('entry' in result) changed[edit.entryId] = result.entry;
    else issues.push(...result.issues);
  }
  for (const entryId of deletedEntryIds) {
    if (!(entryId in current.entries)) {
      issues.push({ entryId, code: 'ENTRY_NOT_FOUND', pointer: null, message: 'The Draft entry does not exist' });
    }
  }
  if (issues.length > 0) return { draft: current, issues };
  const draft = { ...current, entries: { ...current.entries, ...changed } };
  return { draft: deletedEntryIds.length === 0 ? draft : deleteDraftEntries(draft, deletedEntryIds), issues };
}
