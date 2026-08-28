import { z } from 'zod';

export const DAOYUAN_WIKI_LEGAL_VERSION = '2026-08-28' as const;
export const DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE = DAOYUAN_WIKI_LEGAL_VERSION;

export const daoyuanWikiLegalVersionSchema = z.literal(DAOYUAN_WIKI_LEGAL_VERSION);

export type DaoyuanWikiLegalVersion = z.infer<typeof daoyuanWikiLegalVersionSchema>;

export const DAOYUAN_DISCORD_LOGIN_DISCLOSURE =
  '当前登录只向 Discord 申请账户标识、昵称和头像；历史授权附带的邮箱与服务器列表不会使用或保存。';

export const DAOYUAN_WIKI_LEGAL_DOCUMENT = Object.freeze({
  title: '协议与声明',
  href: '/legal/disclaimer' as const,
  operatorName: '道渊 WIKI',
  contactEmail: 'contact@mayuworld.com',
});
