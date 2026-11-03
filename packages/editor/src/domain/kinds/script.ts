import { z } from 'zod';

import { draftScriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { WORKSHOP_ENTRY_TEXT_MAX_LENGTH } from '@daoyuan/domain/mod-content';

import type { EditorEntryKind } from './behavior';

export const scriptEditorKind: EditorEntryKind<'script'> = {
  requiresScriptEditing: true,
  reorderNote: "This order does not set execution order.",
  labelMaxLength: WORKSHOP_ENTRY_TEXT_MAX_LENGTH,
  importedEntry: (candidate) => candidate,
  importSourcePath: (path) => path,
  // A native script ID is a host locator, so scripts have no local identity.
  summary: {
    localId: z.null(),
    label: draftScriptEntrySchemaV1.shape.name,
    localIdPath: null,
    // A script entry is a resource reference that owns its metadata.
    labelPath: ['name'],
  },
};

/**
 * WebMCP advertises each value as JSON Schema. Script `data` is described as a
 * JSON object here; the Draft entry schema enforces its full rules on save.
 */
export const scriptWebMcpDraftEntrySchema = z.strictObject({
  type: z.literal('script'),
  content: draftScriptEntrySchemaV1.extend({
    data: z.record(z.string(), z.json()),
  }),
});
