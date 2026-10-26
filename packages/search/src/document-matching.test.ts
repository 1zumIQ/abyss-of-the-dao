import { describe, expect, it } from 'vitest';

import { matchCatalogSearchDocumentsSubstring } from '@daoyuan/search/substring';
import type { CatalogSearchDocument } from '@daoyuan/search/contracts';

const documents: CatalogSearchDocument[] = [
  {
    key: 'character:1',
    title: '林若悠',
    aliases: ['玉灵宫圣女'],
    keywords: ['玉灵宫'],
    content: '以灵气淬体入门',
    pinyin: ['linruoyou'],
    pinyinInitials: 'lry',
  },
  {
    key: 'character:2',
    title: '林若悠传',
    aliases: [],
    keywords: [],
    content: '',
    pinyin: ['linruoyouzhuan'],
    pinyinInitials: 'lryz',
  },
];

describe('Catalog substring fallback', () => {
  it('honors keyword mode without changing legacy full-text behavior', () => {
    expect(matchCatalogSearchDocumentsSubstring(documents, '淬体', { includeContent: false })).toEqual([]);
    expect(matchCatalogSearchDocumentsSubstring(documents, '玉灵宫', { includeContent: false }))
      .toEqual([expect.objectContaining({ key: 'character:1' })]);
    expect(matchCatalogSearchDocumentsSubstring(documents, '淬体'))
      .toEqual([expect.objectContaining({ key: 'character:1' })]);
  });

  it('mechanically preserves the legacy exact, important, and content priorities', () => {
    expect(matchCatalogSearchDocumentsSubstring(documents, ' 林若悠 ')).toEqual([
      { key: 'character:1', matchTier: 0, score: 0 },
      { key: 'character:2', matchTier: 1, score: 2 },
    ]);
    expect(matchCatalogSearchDocumentsSubstring(documents, '玉灵宫')).toEqual([
      { key: 'character:1', matchTier: 1, score: 1 },
    ]);
    expect(matchCatalogSearchDocumentsSubstring(documents, '淬体')).toEqual([
      { key: 'character:1', matchTier: 3, score: 0 },
    ]);
  });

  it('does not add pinyin recall to the substring fallback', () => {
    expect(matchCatalogSearchDocumentsSubstring(documents, 'lry')).toEqual([]);
  });

  it('normalizes compatibility characters in complete queries', () => {
    expect(matchCatalogSearchDocumentsSubstring([
      { ...documents[0], title: 'abc秘籍' },
    ], ' ＡＢＣ ')).toEqual([
      { key: 'character:1', matchTier: 1, score: 2 },
    ]);
  });
});
