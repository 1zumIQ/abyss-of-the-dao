import type { Locale } from '@daoyuan/i18n/core';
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

function entryKindPresentation(kind: WorkshopDraftEntry['type']) {
  return kind in EDITOR_RESOURCE_ENTRY_FORMS
    ? editorResourceEntryForm(kind as EditorResourceKind)
    : editorEntryForm(kind as WorkshopEntityEntryKind);
}

export function entryTypeLabel(kind: WorkshopDraftEntry['type'], locale: Locale): string {
  return entryKindPresentation(kind).typeLabel(locale);
}

export function entryOrderGroupTitle(kind: WorkshopDraftEntry['type']) {
  return entryKindPresentation(kind).orderGroupTitle;
}
