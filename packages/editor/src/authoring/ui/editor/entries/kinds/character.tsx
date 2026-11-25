'use client';
import { characterRequiresPoolInjection } from '@daoyuan/domain/entry-content/facts';
import { translate } from '@daoyuan/i18n/core';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { BookOpen } from 'lucide-react';

import { messages } from '../messages';
import type { EditorEntryForm } from './behavior';
import { EntityFields } from './entity';
import { entityFieldId } from './field-ids';

export const characterEntryForm: EditorEntryForm<'character'> = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.character"),
  namePlaceholder: "entryworkspace.forExampleEvelyn",
  orderGroupTitle: "entryworkspace.worldbookAndCharacterOrder",
  Action: function CharacterEntryAction({ editable, pending, convert }) {
    const translateCopy = useTranslations(messages);
    return (
      <Button
        type="button"
        size="sm"
        variant="outline"
        disabled={!editable || pending !== null}
        onClick={() => void convert('worldbook').catch(() => undefined)}
      >
        {pending === 'convert' ? (
          <LoadingIcon data-icon="inline-start" />
        ) : (
          <BookOpen aria-hidden="true" data-icon="inline-start" />
        )}
        {pending === 'convert' ? translateCopy("converting2") : translateCopy("entryeditor.convertToWorldbook")}
      </Button>
    );
  },
  Fields: function CharacterEntryFields(props) {
    return <EntityFields {...props} character />;
  },
  showsDependencyNotice: (entry) => characterRequiresPoolInjection(entry.content),
  fieldId: (entry, idPrefix, path) => entityFieldId(idPrefix, path, entry.content),
};
