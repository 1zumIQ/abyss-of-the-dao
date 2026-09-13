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

async function restored(input: readonly OramaSearchDocument<string>[] = documents) {
  const snapshot = await buildOramaSnapshot(input);
  return restoreOramaSnapshot({
    snapshot: JSON.parse(snapshot) as unknown,
    documentCount: input.length,
    decodeDocument(value) {
      return value as OramaSearchDocument<string>;
    },
    validateDocuments(value) {
      expect(value).toHaveLength(input.length);
    },
  });
}

function searchProvider(input: readonly OramaSearchDocument<string>[] = documents) {
  return createOramaSearchProvider({
    provider: 'orama',
    documentCount: input.length,
    loadIndex: () => restored(input),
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
  it('excludes body-only matches in keyword mode while retaining metadata and pinyin', async () => {
    const provider = searchProvider([{ ...documents[0], content: 'bodyneedle lry' }]);
    const signal = new AbortController().signal;
    await expect(provider.search('bodyneedle', signal)).resolves.toMatchObject({
      status: 'success', hits: [expect.objectContaining({ key: 'character:1' })],
    });
    await expect(provider.search('bodyneedle', signal, { includeContent: false }))
      .resolves.toMatchObject({ status: 'success', hits: [] });
    for (const query of ['玉灵宫', 'linru', 'lry']) {
      await expect(provider.search(query, signal, { includeContent: false })).resolves.toMatchObject({
        status: 'success', hits: [expect.objectContaining({ key: 'character:1' })],
      });
    }
  });

  it('does not expand raw text tokens into unrelated Chinese prefixes', async () => {
    const provider = searchProvider([
      { ...documents[0], content: '双目失明，修为高深' },
    ]);

    await expect(provider.search('双修', new AbortController().signal))
      .resolves.toMatchObject({ status: 'success', hits: [] });
  });

  it('searches complete tokens in array fields while preserving pinyin prefixes', async () => {
    const provider = searchProvider();
    const signal = new AbortController().signal;

    await expect(provider.search('玉灵宫', signal)).resolves.toMatchObject({
      status: 'success',
      hits: [expect.objectContaining({ key: 'character:1', matchTier: 1 })],
    });
    await expect(provider.search('linru', signal)).resolves.toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:1', matchTier: 2 }),
        expect.objectContaining({ key: 'character:2', matchTier: 2 }),
      ]),
    });
    await expect(provider.search('lr', signal)).resolves.toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:1', matchTier: 4 }),
        expect.objectContaining({ key: 'character:2', matchTier: 4 }),
      ]),
    });
  });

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
