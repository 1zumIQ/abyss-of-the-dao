import { defineMessages, translate } from '@daoyuan/i18n/core';
import { getHostLocale } from '@daoyuan/i18n/browser';

/** Applause Widget labels. */
const applauseWidgetMessages = defineMessages({
  en: {
    "Applaud": "Applaud",
    "DaoYuan applause window": "DaoYuan applause window",
    "DaoYuan applause": "DaoYuan applause",
  },
  zh: {
    "Applaud": "点赞",
    "DaoYuan applause window": "道渊点赞窗口",
    "DaoYuan applause": "道渊点赞",
  },
});

export function applauseWidgetText(key: keyof typeof applauseWidgetMessages.en, parameters?: Readonly<Record<string, string | number>>): string {
  return translate(applauseWidgetMessages, getHostLocale(), key, parameters);
}
