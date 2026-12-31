import * as z from 'zod';

import { draftScriptEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';

import type { EditorEntryKind } from './behavior';

export const scriptEditorKind: EditorEntryKind<'script'> = {
  requiresScriptEditing: true,
  reorderNote: "This order does not set execution order.",
  labelMaxLength: WORKSHOP_CONTENT_NAME_MAX_LENGTH,
  importedEntry: (candidate) => ({ ...candidate, operation: 'add' }),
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

