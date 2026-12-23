import { translate } from '@daoyuan/i18n/core';

import { messages } from '../messages';
import type { EditorResourceEntryForm } from './behavior';

export const regexEntryForm: EditorResourceEntryForm = {
  typeLabel: (locale) => translate(messages, locale, 'tavernimport.typeRegex'),
  orderGroupTitle: "entryworkspace.regexOrder",
  conversionNote: "entryeditor.regexEntriesCannotBeConvertedToOtherTypes",
};
