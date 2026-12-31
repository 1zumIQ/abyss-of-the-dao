'use client';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const characterEntryForm: EditorEntryForm<'character'> = {
  namePlaceholder: "entryworkspace.forExampleEvelyn",
  conversion: { target: 'worldbook', label: "head.convertToWorldbook" },
  Fields: function CharacterEntryFields(props) {
    return <EntityFields {...props} character />;
  },
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
