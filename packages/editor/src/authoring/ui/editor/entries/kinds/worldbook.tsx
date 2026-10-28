'use client';
import { translate } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';

import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const worldbookEntryForm: EditorEntryForm<'worldbook'> = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.worldbook"),
  namePlaceholder: "entryworkspace.forExampleNorthernLegends",
  orderGroupTitle: "entryworkspace.worldbookAndCharacterOrder",
  Action: function WorldbookEntryAction({ editable, pending, convert }) {
    const translateCopy = useTranslations(messages);
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!editable || pending !== null}
        onClick={() => void convert('character').catch(() => undefined)}
      >
        {pending === 'convert' ? translateCopy("entryeditor.converting") : translateCopy("entryeditor.convertToCharacter")}
      </Button>
    );
  },
  Fields: function WorldbookEntryFields(props) {
    return <EntityFields {...props} character={false} />;
  },
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
