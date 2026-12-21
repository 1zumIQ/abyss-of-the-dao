import { draftRegexEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { WORKSHOP_CONTENT_NAME_MAX_LENGTH } from '@daoyuan/domain/dymod/content-text';

import type { EditorEntryKind } from './behavior';

// Stands in for a missing Regex source ID during the import checks only.
const FALLBACK_REGEX_ID = '00000000-0000-4000-8000-000000000000';

export const regexEditorKind: EditorEntryKind<'regex'> = {
  requiresScriptEditing: false,
  labelMaxLength: WORKSHOP_CONTENT_NAME_MAX_LENGTH,
  importedEntry: (candidate) => ({
    type: 'regex',
    operation: 'add',
    content: {
      id: candidate.sourceId ?? FALLBACK_REGEX_ID,
      ...candidate.content,
    },
  }),
  importSourcePath: (path) => path,
  summary: {
    localId: draftRegexEntrySchemaV1.shape.id,
    label: draftRegexEntrySchemaV1.shape.scriptName,
    // A Regex entry is a resource reference that owns its metadata.
    localIdPath: ['localId'],
    labelPath: ['name'],
  },
};
