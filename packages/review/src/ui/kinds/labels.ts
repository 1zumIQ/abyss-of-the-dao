import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content/kinds';
import { translate, DEFAULT_LOCALE } from '@daoyuan/i18n/core';

import { messages as detailMessages } from '../display/messages';

const REVIEW_ENTRY_KIND_LABEL_KEYS = {
  worldbook: "regexplacementlabels.worldbook",
  character: "entrytypelabels.character",
  regex: "entrytypelabels.regexScript",
  script: "entrytypelabels.tavernHelperScript",
} as const satisfies Record<WorkshopEntryKind, string>;

/** A kind's entry label in the default locale, shared by the kind table and server locators. */
export function reviewEntryKindLabel(kind: WorkshopEntryKind): string {
  return translate(detailMessages, DEFAULT_LOCALE, REVIEW_ENTRY_KIND_LABEL_KEYS[kind]);
}
