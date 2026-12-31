import { defineMessages, translate } from '@daoyuan/i18n/core';
import { getHostLocale } from '@daoyuan/i18n/browser';

/** Term Widget popovers. */
export const termWidgetMessages = defineMessages({
  en: {
    "Workshop · Worldbook": "Workshop · Worldbook",
    "Workshop · Character": "Workshop · Character",
    "Explore lore": "Explore lore",
    "Character": "Character",
    "Setting": "Setting",
  },
  zh: {
    "Workshop · Worldbook": "工坊 · 世界书",
    "Workshop · Character": "工坊 · 角色",
    "Explore lore": "窥探天道",
    "Character": "角色",
    "Setting": "设定",
  },
});

export function termWidgetText(key: keyof typeof termWidgetMessages.en): string {
  return translate(termWidgetMessages, getHostLocale(), key);
}
