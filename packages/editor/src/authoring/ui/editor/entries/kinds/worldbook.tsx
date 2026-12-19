'use client';
import { translate } from '@daoyuan/i18n/core';

import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const worldbookEntryForm: EditorEntryForm<'worldbook'> = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.worldbook"),
  namePlaceholder: "entryworkspace.forExampleNorthernLegends",
  orderGroupTitle: "entryworkspace.worldbookAndCharacterOrder",
  conversion: { target: 'character', label: "head.convertToCharacter" },
  Fields: function WorldbookEntryFields(props) {
    return <EntityFields {...props} character={false} />;
  },
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
