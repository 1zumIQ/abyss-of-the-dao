import 'server-only';

import { defineMessages } from '@daoyuan/i18n/core';
import { DEFAULT_SHARE_MESSAGE } from '@daoyuan/sharing/domain';

/** Interface copy drawn into share OG images. Authored character content is never translated. */
export const ogMessages = defineMessages({
  en: {
    sharedFrom: 'Shared from {siteName}',
    shareExpired: 'Share expired',
    expiredContinue: 'Visit {siteName} to continue browsing the character catalog.',
    defaultShareMessage: DEFAULT_SHARE_MESSAGE.en,
    noAliases: 'No information',
    unknownAffiliation: 'Unknown',
    aliases: 'Aliases',
    noLoreExcerpt: 'No lore excerpt selected',
    characterFooter: 'Shared character · DaoYuan',
    excerptFooter: 'Shared excerpt · DaoYuan',
  },
  zh: {
    sharedFrom: '分享自 {siteName}',
    shareExpired: '分享已过期',
    expiredContinue: '访问 {siteName}，继续浏览人物图鉴。',
    defaultShareMessage: DEFAULT_SHARE_MESSAGE.zh,
    noAliases: '暂无资料',
    unknownAffiliation: '未知',
    aliases: '别名',
    noLoreExcerpt: '未选择设定片段',
    characterFooter: '人物分享 · 道渊',
    excerptFooter: '设定片段分享 · 道渊',
  },
});
