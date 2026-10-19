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
    discordDisclosure: 'Sign-in uses your Discord display name and avatar.',
  },
  zh: {
    title: '协议与声明',
    operatorName: '道渊 WIKI',
    discordDisclosure: '登录将使用你的 Discord 昵称和头像。',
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
