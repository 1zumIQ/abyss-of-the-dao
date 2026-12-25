import 'server-only';

import { defineMessages } from '@daoyuan/i18n/core';

/** Interface copy drawn into social images. Authored content is never translated. */
export const ogMessages = defineMessages({
  en: {
    siteName: 'DaoYuan',
    wiki: 'WIKI',
    workshop: 'Workshop',
    wikiIntroduction: 'Browse DaoYuan characters, portraits and lore across game versions.',
    workshopIntroduction: 'Browse and create DaoYuan MODs and DLC.',
    shareExpired: 'Share expired',
    expiredContinue: 'Visit DaoYuan WIKI to keep browsing characters.',
    message: '“{text}”',
    yanked: 'Withdrawn',
    noSelectableVersion: 'No version available.',
  },
  zh: {
    siteName: '道渊',
    wiki: 'WIKI',
    workshop: '工坊',
    wikiIntroduction: '浏览《道渊》各版本的人物、立绘与世界设定。',
    workshopIntroduction: '浏览并创作道渊 MOD 与 DLC。',
    shareExpired: '分享已过期',
    expiredContinue: '访问道渊 WIKI，继续浏览人物图鉴。',
    message: '「{text}」',
    yanked: '已撤回',
    noSelectableVersion: '暂无可选版本。',
  },
});
