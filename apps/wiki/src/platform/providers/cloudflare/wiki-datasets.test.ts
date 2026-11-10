import { afterEach, describe, expect, it, vi } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { createWikiDatasetReader, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';

const runtime = vi.hoisted(() => ({
  env: {} as { WIKI_DATASETS?: { get: (key: string, options: unknown) => Promise<string | null> } },
}));
vi.mock('cloudflare:workers', () => runtime);

import { createWikiDatasetReadStore } from './wiki-datasets';

describe('Cloudflare Wiki Dataset store', () => {
  afterEach(() => {
    delete runtime.env.WIKI_DATASETS;
  });

  it('caches the pointer briefly and immutable keys for an hour', async () => {
    const get = vi.fn(async (key: string) => `value of ${key}`);
    runtime.env.WIKI_DATASETS = { get };
    const store = createWikiDatasetReadStore();
    const catalogKey = wikiDatasetKeys.catalog('c'.repeat(64));

    await expect(store.getPointer()).resolves.toBe(`value of ${wikiDatasetKeys.current}`);
    await expect(store.getImmutable(catalogKey)).resolves.toBe(`value of ${catalogKey}`);
    expect(get.mock.calls).toEqual([
      [wikiDatasetKeys.current, { type: 'text', cacheTtl: 60 }],
      [catalogKey, { type: 'text', cacheTtl: 3_600 }],
    ]);
  });

  it('reports a Worker without the binding as unavailable published bytes', async () => {
    const reader = createWikiDatasetReader({ store: createWikiDatasetReadStore() });

    const failure = await reader.catalog().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WikiDatasetUnavailableError);
    expect(failure).toMatchObject({ retryable: true, key: wikiDatasetKeys.current });
  });
});
