import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntityEntryKind } from '@daoyuan/domain/entry-content/kinds';

import type { EditorEntryForm, EditorResourceEntryForm } from './behavior';
import { characterEntryForm } from './character';
import { regexEntryForm } from './regex';
import { scriptEntryForm } from './script';
import { worldbookEntryForm } from './worldbook';

type EditorEntryForms = { readonly [Kind in WorkshopEntityEntryKind]: EditorEntryForm<Kind> };

/** Per-kind entry forms, header actions and new-entry examples of the field-edited kinds. */
const EDITOR_ENTRY_FORMS = {
  worldbook: worldbookEntryForm,
  character: characterEntryForm,
} satisfies EditorEntryForms;

/** Regex/script kinds, whose entries are uploaded resources. */
const EDITOR_RESOURCE_ENTRY_FORMS = {
  regex: regexEntryForm,
  script: scriptEntryForm,
} satisfies { readonly [Kind in Exclude<WorkshopDraftEntry['type'], WorkshopEntityEntryKind>]: EditorResourceEntryForm };

type EditorResourceKind = keyof typeof EDITOR_RESOURCE_ENTRY_FORMS;

export function editorEntryForm<Kind extends WorkshopEntityEntryKind>(kind: Kind): EditorEntryForm<Kind> {
  const forms: EditorEntryForms = EDITOR_ENTRY_FORMS;
  return forms[kind];
}

export function editorResourceEntryForm(kind: EditorResourceKind): EditorResourceEntryForm {
  return EDITOR_RESOURCE_ENTRY_FORMS[kind];
}
