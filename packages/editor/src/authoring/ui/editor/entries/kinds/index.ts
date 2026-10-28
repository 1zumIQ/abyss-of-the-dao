import type { Locale } from '@daoyuan/i18n/core';
import type { WorkshopDraftEntry } from '@daoyuan/domain/entry-content';

import type { EditorEntryForm } from './behavior';
import { characterEntryForm } from './character';
import { regexEntryForm } from './regex';
import { scriptEntryForm } from './script';
import { worldbookEntryForm } from './worldbook';

type EditorEntryForms = { readonly [Kind in WorkshopDraftEntry['type']]: EditorEntryForm<Kind> };

/** Per-kind entry forms, header actions, type labels and new-entry examples. */
const EDITOR_ENTRY_FORMS = {
  worldbook: worldbookEntryForm,
  character: characterEntryForm,
  regex: regexEntryForm,
  script: scriptEntryForm,
} satisfies EditorEntryForms;

export function editorEntryForm<Kind extends WorkshopDraftEntry['type']>(
  kind: Kind,
): EditorEntryForm<Kind> {
  const forms: EditorEntryForms = EDITOR_ENTRY_FORMS;
  return forms[kind];
}

export function entryTypeLabel(kind: WorkshopDraftEntry['type'], locale: Locale): string {
  return editorEntryForm(kind).typeLabel(locale);
}
