import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_DISCORD_LOGIN_DISCLOSURE,
  DAOYUAN_WIKI_LEGAL_DOCUMENT,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  daoyuanWikiLegalVersionSchema,
} from './legal';

describe('DaoYuan Wiki legal contract', () => {
  it('exposes the one current Wiki disclaimer', () => {
    expect(DAOYUAN_WIKI_LEGAL_VERSION).toBe('2026-08-28');
    expect(daoyuanWikiLegalVersionSchema.parse(DAOYUAN_WIKI_LEGAL_VERSION))
      .toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    expect(DAOYUAN_WIKI_LEGAL_DOCUMENT).toEqual({
      title: '协议与声明',
      href: '/legal/disclaimer',
      operatorName: '道渊 WIKI',
      contactEmail: 'contact@mayuworld.com',
    });
    expect(DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE).toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    expect(DAOYUAN_DISCORD_LOGIN_DISCLOSURE).toBe(
      '当前登录只向 Discord 申请账户标识、昵称和头像；历史授权附带的邮箱与服务器列表不会使用或保存。',
    );
  });

  it('rejects absent and non-current legal versions', () => {
    expect(daoyuanWikiLegalVersionSchema.safeParse(undefined).success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('2026-08-27').success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('latest').success).toBe(false);
  });
});
