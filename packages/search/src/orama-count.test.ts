import { create, insertMultiple, search } from '@orama/orama';
import { createTokenizer } from '@orama/tokenizers/mandarin';
import { describe, expect, it } from 'vitest';

async function database(documents: { id: string; content: string; title?: string }[]) {
  const index = create({
    schema: { content: 'string', title: 'string' } as const,
    components: {
      tokenizer: createTokenizer({ language: 'mandarin', stopWords: false }),
    },
  });
  await insertMultiple(index, documents.map((document) => ({ title: '', ...document })));
  return index;
}

describe('Orama query token counting', () => {
  it('does not count two prefix expansions as two distinct query tokens', async () => {
    const index = await database([
      { id: 'partial', content: '双目 双眼' },
      { id: 'other-token', content: '修炼' },
    ]);

    const result = await search(index, { term: '双 修', threshold: 0 });

    expect(result.hits).toEqual([]);
  });

  it('keeps complete matches when one query token has multiple prefix expansions', async () => {
    const index = await database([{ id: 'complete', content: '双目 双眼 修炼' }]);

    const result = await search(index, { term: '双 修', threshold: 0 });

    expect(result.hits.map(({ id }) => id)).toEqual(['complete']);
  });

  it('counts each query token even when they match the same indexed word', async () => {
    const index = await database([{ id: 'complete', content: '双目' }]);

    const result = await search(index, { term: '双 双目', threshold: 0 });

    expect(result.hits.map(({ id }) => id)).toEqual(['complete']);
  });

  it('requires the tokens in the same property and respects document filters', async () => {
    const index = await database([
      { id: 'split', title: '双目', content: '修炼' },
      { id: 'complete', title: '双目 双眼 修炼', content: '' },
      { id: 'filtered', title: '双目 修炼', content: '' },
    ]);

    const result = await search(index, {
      term: '双 修',
      threshold: 0,
      where: { title: ['双眼'] },
    });

    expect(result.hits.map(({ id }) => id)).toEqual(['complete']);
    const unfiltered = await search(index, { term: '双 修', threshold: 0 });
    expect(unfiltered.hits.map(({ id }) => id).sort()).toEqual(['complete', 'filtered']);
  });

  it('retains complete results before adding a threshold fraction of partial results', async () => {
    const index = await database([
      { id: 'complete', content: '双目 双眼 修炼' },
      { id: 'partial-one', content: '双目 双眼' },
      { id: 'partial-two', content: '双目' },
      { id: 'partial-three', content: '修炼' },
    ]);

    const partial = await search(index, { term: '双 修', threshold: 0.5 });
    expect(partial.hits).toHaveLength(3);
    expect(partial.hits.map(({ id }) => id)).toContain('complete');

    const all = await search(index, { term: '双 修', threshold: 1 });
    expect(all.hits.map(({ id }) => id).sort()).toEqual([
      'complete', 'partial-one', 'partial-three', 'partial-two',
    ]);
  });

  it('counts typo expansions once per query token', async () => {
    const index = await database([
      { id: 'partial', content: 'cat cot' },
      { id: 'complete', content: 'cat cot dog' },
    ]);

    const result = await search(index, { term: 'cut dog', tolerance: 1, threshold: 0 });

    expect(result.hits.map(({ id }) => id)).toEqual(['complete']);
  });
});
