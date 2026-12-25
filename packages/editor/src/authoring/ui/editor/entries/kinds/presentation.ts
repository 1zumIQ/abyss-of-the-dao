import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';

/** Its own small catalog, so a page that only names entries loads neither the entry forms nor their copy. */
const messages = defineMessages({
  "en": {
    "kind.worldbook": "Worldbook",
    "kind.character": "Character",
    "kind.regex": "Regex",
    "kind.script": "Script",
    "order.entity": "Worldbook and character order",
    "order.regex": "Regex order",
    "order.script": "Script order",
  },
  "zh": {
    "kind.worldbook": "世界书",
    "kind.character": "角色",
    "kind.regex": "正则",
    "kind.script": "脚本",
    "order.entity": "世界书与角色顺序",
    "order.regex": "正则顺序",
    "order.script": "脚本顺序",
  },
});

const ENTRY_KIND_LABELS = {
  worldbook: { type: 'kind.worldbook', orderGroup: 'order.entity' },
  character: { type: 'kind.character', orderGroup: 'order.entity' },
  regex: { type: 'kind.regex', orderGroup: 'order.regex' },
  script: { type: 'kind.script', orderGroup: 'order.script' },
} as const satisfies Record<WorkshopEntryKind, Record<'type' | 'orderGroup', keyof typeof messages.en>>;

export function entryTypeLabel(kind: WorkshopEntryKind, locale: Locale): string {
  return translate(messages, locale, ENTRY_KIND_LABELS[kind].type);
}

/** Title of the list the kind's entries are ordered in. */
export function entryOrderGroupTitle(kind: WorkshopEntryKind, locale: Locale): string {
  return translate(messages, locale, ENTRY_KIND_LABELS[kind].orderGroup);
}
