import { describe, expect, it } from 'vitest';

import {
  DAOYUAN_WIKI_LEGAL_DOCUMENTS,
  DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE,
  DAOYUAN_WIKI_LEGAL_VERSION,
  daoyuanWikiLegalVersionSchema,
  getDaoyuanWikiLegalDocument,
} from './legal';

describe('DaoYuan Wiki legal contract', () => {
  it('exposes one current version and the three canonical Wiki documents', () => {
    expect(DAOYUAN_WIKI_LEGAL_VERSION).toBe('2026-08-26');
    expect(daoyuanWikiLegalVersionSchema.parse(DAOYUAN_WIKI_LEGAL_VERSION))
      .toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    expect(DAOYUAN_WIKI_LEGAL_DOCUMENTS).toEqual([
      {
        kind: 'terms',
        title: '道渊 WIKI 用户协议',
        href: '/legal/terms',
      },
      {
        kind: 'privacy',
        title: '道渊WIKI 隐私政策',
        href: '/legal/privacy',
      },
      {
        kind: 'disclaimer',
        title: '道渊 WIKI 免责声明',
        href: '/legal/disclaimer',
      },
    ]);
    expect(DAOYUAN_WIKI_LEGAL_EFFECTIVE_DATE).toBe(DAOYUAN_WIKI_LEGAL_VERSION);
    expect(getDaoyuanWikiLegalDocument('privacy'))
      .toBe(DAOYUAN_WIKI_LEGAL_DOCUMENTS[1]);
  });

  it('rejects absent and non-current legal versions', () => {
    expect(daoyuanWikiLegalVersionSchema.safeParse(undefined).success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('2026-08-25').success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('latest').success).toBe(false);
  });
});
