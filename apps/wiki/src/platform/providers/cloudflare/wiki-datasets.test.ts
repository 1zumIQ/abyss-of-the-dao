import { AsyncLocalStorage } from 'node:async_hooks';

import { afterEach, describe, expect, it, vi } from 'vitest';

import { wikiDatasetKeys } from '@daoyuan/content/wiki-dataset';
import { createWikiDatasetReader, WikiDatasetUnavailableError } from '@daoyuan/data/dataset-reader';

type Get = (keyOrKeys: string | string[], options: unknown) => Promise<string | null | Map<string, string | null>>;

type PointerNamespace = { getByName(name: string): { read(): Promise<string | null> } };

const runtime = vi.hoisted(() => ({
  env: {} as { WIKI_DATASETS?: { get: Get }; WIKI_CATALOG_POINTER?: PointerNamespace },
}));
vi.mock('cloudflare:workers', () => runtime);

import {
  createWikiDatasetReadStore,
  WIKI_CATALOG_POINTER_NAME,
  type WikiDatasetRequestState,
} from './wiki-datasets';

/** One request's state, as the Wiki's request scope keeps it. */
function oneRequest(): WikiDatasetRequestState {
  const slots = new Map<object, unknown>();
  return <T>(owner: object, create: () => T) => {
    if (!slots.has(owner)) slots.set(owner, create());
    return slots.get(owner) as T;
  };
}
const outsideRequest: WikiDatasetRequestState = () => null;

const revision = (index: number) => index.toString(16).padStart(64, '0');

/** A namespace holding the given keys; bulk reads return a Map, as KV's binding does. */
function namespaceOf(values: ReadonlyMap<string, string>) {
  const get = vi.fn<Get>(async (keyOrKeys) => (
    Array.isArray(keyOrKeys)
      ? new Map(keyOrKeys.map((key) => [key, values.get(key) ?? null]))
      : values.get(keyOrKeys) ?? null
  ));
  runtime.env.WIKI_DATASETS = { get };
  return get;
}

describe('Cloudflare Wiki Dataset store', () => {
  afterEach(() => {
    delete runtime.env.WIKI_DATASETS;
    delete runtime.env.WIKI_CATALOG_POINTER;
  });

  it('reads the pointer from its Durable Object and never from the namespace copy', async () => {
    const read = vi.fn(async () => 'pointer');
    const getByName = vi.fn(() => ({ read }));
    runtime.env.WIKI_CATALOG_POINTER = { getByName };
    const get = namespaceOf(new Map([[wikiDatasetKeys.current, 'stale copy']]));
    const store = createWikiDatasetReadStore({ requestState: outsideRequest });

    await expect(store.getPointer()).resolves.toBe('pointer');
    expect(getByName).toHaveBeenCalledWith(WIKI_CATALOG_POINTER_NAME);
    expect(get).not.toHaveBeenCalled();
  });

  it('reports a pointer that cannot be read as unavailable published bytes', async () => {
    const cause = new Error('Durable Object reset');
    runtime.env.WIKI_CATALOG_POINTER = { getByName: () => ({ read: () => Promise.reject(cause) }) };
    const store = createWikiDatasetReadStore({ requestState: outsideRequest });

    const failure = await store.getPointer().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WikiDatasetUnavailableError);
    expect(failure).toMatchObject({ retryable: true, key: wikiDatasetKeys.current, cause });
  });

  it('reads the pointer again through a new stub after a retryable failure', async () => {
    const lost = Object.assign(new Error('Network connection lost.'), { retryable: true });
    const stubs = [
      { read: vi.fn(() => Promise.reject(lost)) },
      { read: vi.fn(async () => 'pointer') },
    ];
    runtime.env.WIKI_CATALOG_POINTER = { getByName: vi.fn(() => stubs.shift()!) };
    const store = createWikiDatasetReadStore({ requestState: outsideRequest });

    await expect(store.getPointer()).resolves.toBe('pointer');
    expect(stubs).toEqual([]);
  });

  it.each([
    ['a second retryable failure', [{ retryable: true }, { retryable: true }], 2],
    ['an overloaded object', [{ retryable: true, overloaded: true }], 1],
    ['a failure the runtime does not mark retryable', [{}], 1],
  ])('answers %s as unavailable published bytes', async (_case, failures, reads) => {
    const errors = failures.map((marks) => Object.assign(new Error('Durable Object failure'), marks));
    const read = vi.fn(() => Promise.reject(errors.shift()));
    runtime.env.WIKI_CATALOG_POINTER = { getByName: () => ({ read }) };
    const store = createWikiDatasetReadStore({ requestState: outsideRequest });

    const failure = await store.getPointer().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WikiDatasetUnavailableError);
    expect(failure).toMatchObject({ retryable: true, key: wikiDatasetKeys.current });
    expect(read).toHaveBeenCalledTimes(reads);
  });

  it('caches referenced keys for an hour and URL-named keys briefly', async () => {
    const catalogKey = wikiDatasetKeys.catalog('c'.repeat(64));
    const manifestKey = wikiDatasetKeys.dataset('d'.repeat(64));
    const get = namespaceOf(new Map([
      [catalogKey, 'catalog'],
      [manifestKey, 'manifest'],
    ]));
    const store = createWikiDatasetReadStore({ requestState: outsideRequest });

    await expect(store.getReferenced(catalogKey)).resolves.toBe('catalog');
    await expect(store.getRequested(manifestKey)).resolves.toBe('manifest');
    await expect(store.getRequested(wikiDatasetKeys.dataset('e'.repeat(64)))).resolves.toBeNull();
    expect(get.mock.calls).toEqual([
      [catalogKey, { type: 'text', cacheTtl: 3_600 }],
      [manifestKey, { type: 'text', cacheTtl: 60 }],
      [wikiDatasetKeys.dataset('e'.repeat(64)), { type: 'text', cacheTtl: 60 }],
    ]);
  });

  it('reads the entry documents one request starts in one tick in bulk reads of at most 100 keys', async () => {
    const entryKeys = Array.from({ length: 150 }, (_, index) => wikiDatasetKeys.entry(revision(index)));
    const searchKey = wikiDatasetKeys.search('a'.repeat(64), 'characters');
    const missingKey = wikiDatasetKeys.entry('b'.repeat(64));
    const get = namespaceOf(new Map([
      ...entryKeys.map((key) => [key, `value of ${key}`] as const),
      [searchKey, 'search'],
    ]));
    const store = createWikiDatasetReadStore({ requestState: oneRequest() });

    const reads = await Promise.all([
      ...entryKeys.map((key) => store.getReferenced(key)),
      store.getReferenced(entryKeys[0]!),
      store.getReferenced(missingKey),
      store.getReferenced(searchKey),
    ]);

    expect(reads).toEqual([
      ...entryKeys.map((key) => `value of ${key}`),
      `value of ${entryKeys[0]}`,
      null,
      'search',
    ]);
    const bulk = get.mock.calls.filter(([keys]) => Array.isArray(keys));
    expect(bulk.map(([keys]) => (keys as string[]).length)).toEqual([100, 51]);
    expect(new Set(bulk.flatMap(([keys]) => keys as string[]))).toEqual(new Set([...entryKeys, missingKey]));
    expect(bulk.every(([, options]) => (options as { cacheTtl: number }).cacheTtl === 3_600)).toBe(true);
    expect(get.mock.calls.filter(([key]) => !Array.isArray(key))).toEqual([[searchKey, { type: 'text', cacheTtl: 3_600 }]]);

    // A later tick starts a new batch.
    await store.getReferenced(entryKeys[1]!);
    expect(get.mock.calls.at(-1)).toEqual([[entryKeys[1]], { type: 'text', cacheTtl: 3_600 }]);
  });

  it('never shares a bulk read between requests and reads singly outside a request', async () => {
    const entryKeys = [0, 1, 2].map((index) => wikiDatasetKeys.entry(revision(index)));
    const get = namespaceOf(new Map(entryKeys.map((key) => [key, `value of ${key}`] as const)));
    const requests = new AsyncLocalStorage<WikiDatasetRequestState>();
    const store = createWikiDatasetReadStore({
      requestState: (owner, create) => requests.getStore()!(owner, create),
    });

    const [first, second] = await Promise.all([
      requests.run(oneRequest(), () => store.getReferenced(entryKeys[0]!)),
      requests.run(oneRequest(), () => store.getReferenced(entryKeys[1]!)),
    ]);
    expect([first, second]).toEqual(entryKeys.slice(0, 2).map((key) => `value of ${key}`));
    expect(get.mock.calls.map(([keys]) => keys)).toEqual([[entryKeys[0]], [entryKeys[1]]]);

    const outside = createWikiDatasetReadStore({ requestState: outsideRequest });
    await expect(outside.getReferenced(entryKeys[2]!)).resolves.toBe(`value of ${entryKeys[2]}`);
    expect(get.mock.calls.at(-1)).toEqual([entryKeys[2], { type: 'text', cacheTtl: 3_600 }]);
  });

  it('fails only the keys of a bulk read that failed', async () => {
    const entryKeys = Array.from({ length: 101 }, (_, index) => wikiDatasetKeys.entry(revision(index)));
    const failure = new Error('KV bulk read failed');
    const get = vi.fn<Get>(async (keys) => {
      if ((keys as string[]).length === 100) throw failure;
      return new Map((keys as string[]).map((key) => [key, 'value']));
    });
    runtime.env.WIKI_DATASETS = { get };
    const store = createWikiDatasetReadStore({ requestState: oneRequest() });

    const reads = await Promise.allSettled(entryKeys.map((key) => store.getReferenced(key)));
    expect(reads.slice(0, 100).every((read) => read.status === 'rejected' && read.reason === failure)).toBe(true);
    expect(reads[100]).toEqual({ status: 'fulfilled', value: 'value' });
  });

  it('reports a Worker without the bindings as unavailable published bytes', async () => {
    const reader = createWikiDatasetReader({ store: createWikiDatasetReadStore({ requestState: outsideRequest }) });

    const failure = await reader.catalog().catch((error: unknown) => error);
    expect(failure).toBeInstanceOf(WikiDatasetUnavailableError);
    expect(failure).toMatchObject({ retryable: true, key: wikiDatasetKeys.current });
    await expect(reader.datasetAt('d'.repeat(64))).rejects.toBeInstanceOf(WikiDatasetUnavailableError);
  });
});
