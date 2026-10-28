'use client';
import { translate } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';

import { ScriptFields } from './EntryFields';
import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { scriptFieldId } from './field-ids';

export const scriptEntryForm: EditorEntryForm<'script'> = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.script"),
  namePlaceholder: "entryworkspace.forExampleStatusBar",
  orderGroupTitle: "entryworkspace.scriptOrder",
  Action: function ScriptEntryAction() {
    const translateCopy = useTranslations(messages);
    return <p className="c-entries-editor__note">{translateCopy("entryeditor.scriptEntriesCannotBeConvertedToOtherTypes")}</p>;
  },
  Fields: function ScriptEntryFields({ entry, update, editable, idPrefix, focusTargetId, textPosition }) {
    return (
      <ScriptFields
        idPrefix={`${idPrefix}-script`}
        content={entry.content}
        disabled={!editable}
        focusTargetId={focusTargetId}
        textPosition={textPosition}
        onChange={(content) => update({ type: 'script', content })}
      />
    );
  },
  fieldId: (_entry, idPrefix, path) => scriptFieldId(`${idPrefix}-script`, path),
};
