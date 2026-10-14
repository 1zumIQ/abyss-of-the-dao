import { describe, expect, it } from 'vitest';

import {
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
  });

  it('rejects absent and non-current legal versions', () => {
    expect(daoyuanWikiLegalVersionSchema.safeParse(undefined).success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('2026-08-27').success).toBe(false);
    expect(daoyuanWikiLegalVersionSchema.safeParse('latest').success).toBe(false);
  });
});
