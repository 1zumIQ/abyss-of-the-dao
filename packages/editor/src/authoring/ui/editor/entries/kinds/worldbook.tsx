'use client';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const worldbookEntryForm: EditorEntryForm<'worldbook'> = {
  namePlaceholder: "entryworkspace.forExampleNorthernLegends",
  conversion: { target: 'character', label: "head.convertToCharacter" },
  Fields: function WorldbookEntryFields(props) {
    return <EntityFields {...props} character={false} />;
  },
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
