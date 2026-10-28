import { z } from 'zod';

import { draftRegexEntrySchemaV1 } from '@daoyuan/domain/entry-content/draft-content';
import { workshopEntryLocalId } from '@daoyuan/domain/entry-content/facts';
import { WORKSHOP_ENTRY_TEXT_MAX_LENGTH } from '@daoyuan/domain/mod-content';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import type { EditorEntryKind } from './behavior';

// Stands in for a missing Regex source ID during the import checks only.
const FALLBACK_REGEX_ID = '00000000-0000-4000-8000-000000000000';

export const regexEditorKind: EditorEntryKind<'regex'> = {
  requiresScriptEditing: false,
  labelMaxLength: WORKSHOP_ENTRY_TEXT_MAX_LENGTH,
  create({ current, label, identities }) {
    const regexId = z.uuidv4().parse(identities.regexId());
    if (Object.values(current.entries).some((entry) => workshopEntryLocalId(entry) === regexId)) {
      throw new WorkshopAuthoringError(
        'ENTRY_IDENTITY_CHANGED',
        'Generated Regex identity already exists',
      );
    }
    return {
      type: 'regex',
      content: {
        id: regexId,
        scriptName: label,
        disabled: false,
        runOnEdit: false,
        findRegex: '',
        trimStrings: [],
        replaceString: '',
        placement: [],
        substituteRegex: 0,
        minDepth: null,
        maxDepth: null,
        markdownOnly: false,
        promptOnly: false,
      },
    };
  },
  importCandidate(candidate, { usedLocalIds, identities }) {
    const sourceId = candidate.sourceId;
    if (sourceId !== null && !usedLocalIds.has(sourceId)) {
      usedLocalIds.add(sourceId);
      return { type: 'regex', content: { ...candidate.content, id: sourceId } };
    }
    const localId = draftRegexEntrySchemaV1.shape.id.parse(identities.regexId());
    if (usedLocalIds.has(localId)) {
      throw new WorkshopAuthoringError(
        'ENTRY_IDENTITY_CHANGED',
        'Generated Regex identity already exists',
      );
    }
    usedLocalIds.add(localId);
    return { type: 'regex', content: { ...candidate.content, id: localId } };
  },
  importedEntry: (candidate) => ({
    type: 'regex',
    content: {
      id: candidate.sourceId ?? FALLBACK_REGEX_ID,
      ...candidate.content,
    },
  }),
  importSourcePath: (path) => path,
  summary: {
    localId: draftRegexEntrySchemaV1.shape.id,
    label: draftRegexEntrySchemaV1.shape.scriptName,
    localIdPath: ['content', 'id'],
    labelPath: ['content', 'scriptName'],
  },
};
