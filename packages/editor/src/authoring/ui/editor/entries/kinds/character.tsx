'use client';
import { characterRequiresPoolInjection } from '@daoyuan/domain/entry-content/facts';
import { translate } from '@daoyuan/i18n/core';

import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const characterEntryForm: EditorEntryForm<'character'> = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.character"),
  namePlaceholder: "entryworkspace.forExampleEvelyn",
  orderGroupTitle: "entryworkspace.worldbookAndCharacterOrder",
  conversion: { target: 'worldbook', label: "head.convertToWorldbook" },
  Fields: function CharacterEntryFields(props) {
    return <EntityFields {...props} character />;
  },
  showsDependencyNotice: (entry) => characterRequiresPoolInjection(entry.content),
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
