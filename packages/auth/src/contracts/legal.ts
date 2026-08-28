import { z } from 'zod';

export const DAOYUAN_WIKI_LEGAL_VERSION = '2026-08-28' as const;
export const DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE = DAOYUAN_WIKI_LEGAL_VERSION;

export const daoyuanWikiLegalVersionSchema = z.literal(DAOYUAN_WIKI_LEGAL_VERSION);

export type DaoyuanWikiLegalVersion = z.infer<typeof daoyuanWikiLegalVersionSchema>;

export const DAOYUAN_WIKI_LEGAL_DOCUMENT = Object.freeze({
  title: '协议与声明',
  href: '/legal/disclaimer' as const,
  operatorName: '道渊 WIKI',
  contactEmail: 'contact@mayuworld.com',
});
