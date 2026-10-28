'use client';
import { useTranslations } from '@daoyuan/i18n/react';

import { RegexFields } from './EntryFields';
import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { regexFieldId } from './field-ids';

export const regexEntryForm: EditorEntryForm<'regex'> = {
  typeLabel: () => 'Regex',
  namePlaceholder: "entryworkspace.forExampleRemoveExtraBlankLines",
  orderGroupTitle: "entryworkspace.regexOrder",
  Action: function RegexEntryAction() {
    const translateCopy = useTranslations(messages);
    return <p className="c-entries-editor__note">{translateCopy("entryeditor.regexEntriesCannotBeConvertedToOtherTypes")}</p>;
  },
  Fields: function RegexEntryFields({ entry, update, editable, idPrefix, focusTargetId, textPosition }) {
    return (
      <RegexFields
        idPrefix={idPrefix}
        content={entry.content}
        disabled={!editable}
        focusTargetId={focusTargetId}
        textPosition={textPosition}
        onChange={(content) => update({ type: 'regex', content })}
      />
    );
  },
  fieldId: (entry, idPrefix, path) => regexFieldId(idPrefix, path, entry.content),
};
