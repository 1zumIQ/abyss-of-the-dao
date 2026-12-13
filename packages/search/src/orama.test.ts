import * as Effect from 'effect/Effect';
import { describe, expect, it } from 'vitest';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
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
  const snapshot = await runPromise(buildOramaSnapshot(input));
  return runPromise(restoreOramaSnapshot({
    snapshot: JSON.parse(snapshot) as unknown,
    documentCount: input.length,
    validateDocuments(value) {
      expect(value).toHaveLength(input.length);
    },
  }));
}

function searchProvider(input: readonly OramaSearchDocument<string>[] = documents) {
  return createOramaSearchProvider({
    provider: 'orama',
    documentCount: input.length,
    loadIndex: () => awaitPort(restored(input)),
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
  it('loads the index again for the next search after a load failed', async () => {
    let loads = 0;
    const provider = createOramaSearchProvider({
      provider: 'orama',
      documentCount: documents.length,
      loadIndex: () => {
        loads += 1;
        return loads === 1 ? Effect.fail(new TypeError('Failed to fetch')) : awaitPort(restored());
      },
      tiers: { titleExact: 0, important: 1, pinyin: 2, content: 3, pinyinInitials: 4 },
    });
    const signal = new AbortController().signal;

    expect(await provider.search('林若悠', signal)).toMatchObject({ status: 'unavailable' });
    expect(await provider.search('林若悠', signal)).toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([expect.objectContaining({ key: 'character:1' })]),
    });
    expect(loads).toBe(2);
  });

  it('keeps loading the index for the next search after an aborted search stopped waiting', async () => {
    let loads = 0;
    let release!: () => void;
    const released = new Promise<void>((resolve) => {
      release = resolve;
    });
    const provider = createOramaSearchProvider({
      provider: 'orama',
      documentCount: documents.length,
      loadIndex: () => {
        loads += 1;
        return awaitPort(released.then(() => restored()));
      },
      tiers: { titleExact: 0, important: 1, pinyin: 2, content: 3, pinyinInitials: 4 },
    });
    const controller = new AbortController();
    const reason = new Error('superseded');
    const aborted = provider.search('林若悠', controller.signal);
    controller.abort(reason);
    await expect(aborted).rejects.toBe(reason);

    const next = provider.search('林若悠', new AbortController().signal);
    release();
    await expect(next).resolves.toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([expect.objectContaining({ key: 'character:1' })]),
    });
    expect(loads).toBe(1);
  });

  it('omits unused property sorting indexes from persisted snapshots', async () => {
    const snapshot: unknown = JSON.parse(await runPromise(buildOramaSnapshot(documents)));
    expect(snapshot).toHaveProperty('sorting', { enabled: false });
  });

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

  it.each([
    ['林若悠', 'character:1', 0],
    ['卡斯蒂利亚·哈布斯堡', 'character:3', 0],
    ['斯蒂利亚', 'character:3', 1],
    ['lin ruo you', 'character:1', 2],
    ['lry', 'character:1', 4],
  ] as const)('ranks %s for %s in tier %s', async (query, key, matchTier) => {
    const provider = searchProvider();
    const signal = new AbortController().signal;
    expect(await provider.search(query, signal)).toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([expect.objectContaining({ key, matchTier })]),
    });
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
