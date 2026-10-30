import { translate, type Locale } from '@daoyuan/i18n/core';
import type { ScriptReviewToolStage } from '@daoyuan/script-review/domain/attempt';

import { scriptReviewMessages } from './messages';

/** The Intl locale that formats dates and lists for a page locale. */
export function scriptReviewIntlLocale(locale: Locale): string {
  return locale === 'zh' ? 'zh-CN' : 'en-US';
}

/** Tool stage labels joined as one list in the page locale, such as stages a retry skips. */
export function formatScriptReviewStageList(locale: Locale, stages: readonly ScriptReviewToolStage[]): string {
  return new Intl.ListFormat(scriptReviewIntlLocale(locale), { type: 'conjunction' })
    .format(stages.map((stage) => translate(scriptReviewMessages, locale, `stage.${stage}`)));
}
