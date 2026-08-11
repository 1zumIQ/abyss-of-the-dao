import { describe, expect, it } from 'vitest';

import {
  buildOramaSnapshot,
  createOramaSearchProvider,
  restoreOramaSnapshot,
  type OramaSearchDocument,
} from '@daoyuan/search/orama';

const documents = [
  {
    key: 'character:1',
    title: '林若悠',
    aliases: ['若悠'],
    keywords: ['玉灵宫'],
    content: '林若悠来自玉灵宫，是天南修士',
    pinyin: ['linruoyou', 'ruoyou', 'yulinggong'],
    pinyinInitials: 'lry',
  },
  {
    key: 'character:2',
    title: '林若',
    aliases: [],
    keywords: ['归元宗'],
    content: '一名女子游历北境',
    pinyin: ['linruo', 'guiyuanzong'],
    pinyinInitials: 'lr',
  },
  {
    key: 'character:3',
    title: '卡斯蒂利亚·哈布斯堡',
    aliases: [],
    keywords: ['散修'],
    content: '卡斯蒂利亚·哈布斯堡是一名散修',
    pinyin: ['kasidiliyahabusibao', 'sanxiu'],
    pinyinInitials: 'ksdlyhbsb',
  },
] as const satisfies readonly OramaSearchDocument<string>[];

async function restored() {
  const snapshot = await buildOramaSnapshot(documents);
  return restoreOramaSnapshot({
    snapshot: JSON.parse(snapshot) as unknown,
    documentCount: documents.length,
    decodeDocument(value) {
      return value as OramaSearchDocument<string>;
    },
    validateDocuments(value) {
      expect(value).toHaveLength(documents.length);
    },
  });
}

function searchProvider() {
  return createOramaSearchProvider({
    provider: 'orama',
    documentCount: documents.length,
    loadIndex: restored,
    tiers: {
      titleExact: 0,
      important: 1,
      pinyin: 2,
      content: 3,
      pinyinInitials: 4,
    },
  });
}

describe('Orama search adapter', () => {
  it('restores and validates every document through public search results', async () => {
    const index = await restored();
    expect(index.documents.map(({ key }) => key).sort()).toEqual([
      'character:1',
      'character:2',
      'character:3',
    ]);
  });

  it('combines hard tiers before engine score', async () => {
    const provider = searchProvider();
    const signal = new AbortController().signal;

    const exact = await provider.search('林若悠', signal);
    expect(exact.status).toBe('success');
    if (exact.status === 'success') {
      expect(exact.hits.find(({ key }) => key === 'character:1')?.matchTier).toBe(0);
    }
    const punctuatedTitle = await provider.search('卡斯蒂利亚·哈布斯堡', signal);
    expect(punctuatedTitle.status).toBe('success');
    if (punctuatedTitle.status === 'success') {
      expect(punctuatedTitle.hits.find(({ key }) => key === 'character:3')?.matchTier).toBe(0);
    }
    const titleSubstring = await provider.search('斯蒂利亚', signal);
    expect(titleSubstring.status).toBe('success');
    if (titleSubstring.status === 'success') {
      expect(titleSubstring.hits.find(({ key }) => key === 'character:3')?.matchTier).toBe(1);
    }
    const pinyin = await provider.search('lin ruo you', signal);
    expect(pinyin.status).toBe('success');
    if (pinyin.status === 'success') {
      expect(pinyin.hits.find(({ key }) => key === 'character:1')?.matchTier).toBe(2);
    }
    const initials = await provider.search('lry', signal);
    expect(initials.status).toBe('success');
    if (initials.status === 'success') {
      expect(initials.hits.find(({ key }) => key === 'character:1')?.matchTier).toBe(4);
    }
  });

  it('requires every query token to match within a tier query', async () => {
    const provider = searchProvider();
    const signal = new AbortController().signal;

    const matching = await provider.search('林若悠 玉灵宫', signal);
    expect(matching).toMatchObject({
      status: 'success',
      hits: [
        expect.objectContaining({ key: 'character:1', matchTier: 3 }),
      ],
    });

    const partial = await provider.search('女客人', signal);
    expect(partial).toMatchObject({ status: 'success', hits: [] });
  });
});
