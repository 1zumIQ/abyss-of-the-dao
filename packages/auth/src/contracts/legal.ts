import { defineMessages, translate, type Locale } from '@daoyuan/i18n/core';
import { z } from 'zod';

export const DAOYUAN_WIKI_LEGAL_VERSION = '2026-08-28' as const;
export const DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE = DAOYUAN_WIKI_LEGAL_VERSION;

export const daoyuanWikiLegalVersionSchema = z.literal(DAOYUAN_WIKI_LEGAL_VERSION);

export type DaoyuanWikiLegalVersion = z.infer<typeof daoyuanWikiLegalVersionSchema>;

const legalMessages = defineMessages({
  en: {
    title: 'Terms and notices',
    operatorName: 'DaoYuan WIKI',
    discordDisclosure: 'Sign-in only requests your Discord account ID, display name and avatar. Email addresses and server lists included in historical authorizations are neither used nor stored.',
  },
  zh: {
    title: '协议与声明',
    operatorName: '道渊 WIKI',
    discordDisclosure: '当前登录只向 Discord 申请账户标识、昵称和头像；历史授权附带的邮箱与服务器列表不会使用或保存。',
  },
});

export function getDiscordLoginDisclosure(locale: Locale = 'en'): string {
  return translate(legalMessages, locale, 'discordDisclosure');
}

export const DAOYUAN_DISCORD_LOGIN_DISCLOSURE = getDiscordLoginDisclosure();

export function getDaoyuanWikiLegalDocument(locale: Locale = 'en') {
  return Object.freeze({
    title: translate(legalMessages, locale, 'title'),
    href: '/legal/disclaimer' as const,
    operatorName: translate(legalMessages, locale, 'operatorName'),
    contactEmail: 'contact@mayuworld.com',
  });
}

export const DAOYUAN_WIKI_LEGAL_DOCUMENT = getDaoyuanWikiLegalDocument();
