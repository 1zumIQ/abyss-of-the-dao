import { translate } from '@daoyuan/i18n/core';

import { messages } from '../messages';
import type { EditorResourceEntryForm } from './behavior';

export const scriptEntryForm: EditorResourceEntryForm = {
  typeLabel: (locale) => translate(messages, locale, "entryworkspace.script"),
  orderGroupTitle: "entryworkspace.scriptOrder",
  conversionNote: "entryeditor.scriptEntriesCannotBeConvertedToOtherTypes",
};
