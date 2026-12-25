import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { translate, DEFAULT_LOCALE, type Locale } from '@daoyuan/i18n/core';

import { messages as detailMessages } from '../display/messages';

const REVIEW_ENTRY_KIND_LABEL_KEYS = {
  worldbook: "regexplacementlabels.worldbook",
  character: "entrytypelabels.character",
  regex: "entrytypelabels.regexScript",
  script: "entrytypelabels.tavernHelperScript",
} as const satisfies Record<WorkshopEntryKind, string>;

/** The order the entry list groups kinds in. It lives here so that the list loads no kind's renderer. */
export const REVIEW_ENTRY_GROUP_ORDER = Object.keys(REVIEW_ENTRY_KIND_LABEL_KEYS) as readonly WorkshopEntryKind[];

/** A kind's entry label. Server locators have no reader's locale and use the default. */
export function reviewEntryKindLabel(kind: WorkshopEntryKind, locale: Locale = DEFAULT_LOCALE): string {
  return translate(detailMessages, locale, REVIEW_ENTRY_KIND_LABEL_KEYS[kind]);
}
