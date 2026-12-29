// @vitest-environment node

import { webcrypto } from 'node:crypto';
import { readRelatedFailures } from '@daoyuan/effect-kit/failure-run';
import { generatedCatalogSource } from '@daoyuan/data/testing/generated-catalog';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { setWikiClientRemoteReporter, type WikiClientFailure } from '@daoyuan/wiki-observability/client';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { getCatalogSearchResourceResponse } from '@/shared/search/search-http';
import { createRevisionSearchResourceLocator } from '@/shared/testing/revision-search-locator';
import {
  getWikiCatalogSearchProvider,
  resetWikiCatalogSearchProvider,
  type CatalogSearchIdentity,
} from './search-provider';
import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';

// The generated resources, located by the search revision they carry.
const session = {
  searchRevision: catalogSearchRevisions.v53,
  token: catalogSearchRevisions.v53.slice('sha256:'.length),
};
const locate = createRevisionSearchResourceLocator(generatedCatalogSearchAssets);
let identity: CatalogSearchIdentity;
let expectedKeys: string[];

beforeAll(async () => {
  const index = await generatedCatalogSource.loadDatasetIndex('v53');
  identity = {
    sourceVersion: 'v53',
    scope: 'characters',
  };
  expectedKeys = index.characters.map(({ id }) => `character:${id}`);
});

/** What the consented reporter would send. */
const sent: WikiClientFailure[] = [];
setWikiClientRemoteReporter((failure) => {
  sent.push(failure);
  return Promise.resolve('accepted');
});

beforeEach(() => {
  sent.length = 0;
  vi.stubGlobal('crypto', webcrypto);
});

afterEach(() => {
  resetWikiCatalogSearchProvider(identity, session);
  vi.unstubAllGlobals();
});

async function routeResponse(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'https://wiki.test');
  const segments = url.pathname.split('/');
  return getCatalogSearchResourceResponse(locate, segments.at(-3), segments.at(-1));
}

describe('Wiki Catalog browser search provider', () => {
  it('verifies and searches served resources without native SubtleCrypto', async () => {
    vi.stubGlobal('crypto', { getRandomValues: webcrypto.getRandomValues.bind(webcrypto) });
    vi.stubGlobal('fetch', vi.fn(routeResponse));

    const result = await getWikiCatalogSearchProvider(identity, session, expectedKeys)
      .search('林若悠', new AbortController().signal);

    expect(result).toMatchObject({
      status: 'success',
      hits: expect.arrayContaining([expect.objectContaining({ key: 'character:2' })]),
    });
  });

  it('accepts an immutable cached manifest after a timestamp-only data rebuild', async () => {
    const pageData = await generatedCatalogSource.loadDatasetIndex('v53');
    const { manifest } = await generatedCatalogSearchAssets.loadManifest('v53');
    const cachedManifest = {
      ...manifest,
      data: {
        ...manifest.data,
        generatedAt: new Date(Date.parse(pageData.generatedAt) - 86_400_000).toISOString(),
      },
    };
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
      String(input).includes('/manifest.')
        ? Response.json(cachedManifest)
        : routeResponse(input)
    )));

    const result = await getWikiCatalogSearchProvider(identity, session, expectedKeys)
      .search('林若悠', new AbortController().signal);

    expect(result).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([expect.objectContaining({ key: 'character:2', matchTier: 0 })]),
    });
  });

  it.each([
    ['lore', '态生成机', 'lore:0'],
    ['fortunes', '命之子机', 'fortune:1'],
  ] as const)('supplements complete content fragments in %s', async (scope, query, key) => {
    const dataset = scope === 'lore'
      ? await generatedCatalogSource.loadLoreIndex('v53')
      : await generatedCatalogSource.loadFortuneIndex('v53');
    const keys = 'entries' in dataset
      ? dataset.entries.map(({ id }) => `lore:${id}`)
      : dataset.fortunes.map(({ id }) => `fortune:${id}`);
    const scopeIdentity = { ...identity, scope };
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    try {
      const result = await getWikiCatalogSearchProvider(scopeIdentity, session, keys)
        .search(query, new AbortController().signal);
      expect(result).toMatchObject({
        status: 'success',
        provider: 'orama',
        hits: expect.arrayContaining([expect.objectContaining({ key, matchTier: 3 })]),
      });
      expect(fetchMock.mock.calls.some(([url]) => String(url).includes('.legacy.'))).toBe(false);
    } finally {
      resetWikiCatalogSearchProvider(scopeIdentity, session);
    }
  });

  it('includes complete legacy matches without Chinese prefix false positives or another download', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
      String(input).includes('characters.orama.')
        ? Response.json({ invalid: true })
        : routeResponse(input)
    )));
    const signal = new AbortController().signal;
    const legacy = await getWikiCatalogSearchProvider(identity, session, expectedKeys)
      .search('双修', signal);
    expect(legacy.status).toBe('success');
    if (legacy.status !== 'success') return;
    expect(legacy.hits.length).toBeGreaterThan(0);

    resetWikiCatalogSearchProvider(identity, session);
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    const result = await getWikiCatalogSearchProvider(identity, session, expectedKeys)
      .search('双修', signal);

    expect(result.status).toBe('success');
    if (result.status !== 'success') return;
    const keys = result.hits.map(({ key }) => key);
    expect(keys).toEqual(expect.arrayContaining(legacy.hits.map(({ key }) => key)));
    expect(keys).not.toContain('character:61'); // 大衍: 双目、双眼 do not mean 双修.
    expect(new Set(keys).size).toBe(keys.length);
    expect(fetchMock.mock.calls.some(([url]) => String(url).includes('.legacy.'))).toBe(false);
  });

  it('reuses downloaded and validated resources across preload and subsequent queries', async () => {
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    const provider = getWikiCatalogSearchProvider(identity, session, expectedKeys);

    await provider.preload();
    const result = await provider.search('林若悠', new AbortController().signal);

    expect(result).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:2', matchTier: 0 }),
      ]),
    });
    const downloads = fetchMock.mock.calls.length;
    await provider.search('韩立', new AbortController().signal);
    expect(downloads).toBeGreaterThan(0);
    expect(fetchMock).toHaveBeenCalledTimes(downloads);
    expect(fetchMock.mock.calls.some(([url]) => (
      String(url).includes('characters.legacy.')
    ))).toBe(false);
  });

  it('shares the verified manifest across concurrent scopes while loading each index separately', async () => {
    const lore = { ...identity, scope: 'lore' } as const;
    const { entries } = await generatedCatalogSource.loadLoreIndex('v53');
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    try {
      const signal = new AbortController().signal;
      const results = await Promise.all([
        getWikiCatalogSearchProvider(identity, session, expectedKeys).search('林若悠', signal),
        getWikiCatalogSearchProvider(lore, session, entries.map(({ id }) => `lore:${id}`)).search('态生成机', signal),
      ]);
      expect(results.map((result) => result.status === 'success' && result.provider)).toEqual(['orama', 'orama']);
      expect(fetchMock.mock.calls.filter(([url]) => String(url).includes('/manifest.'))).toHaveLength(1);
    } finally {
      resetWikiCatalogSearchProvider(lore, session);
    }
  });

  it('keeps the replacement Dataset provider when its predecessor resets the same search revision', async () => {
    const expired = { ...session, token: 'f'.repeat(64) };
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    const signal = new AbortController().signal;
    const search = () => getWikiCatalogSearchProvider(identity, session, expectedKeys).search('林若悠', signal);
    getWikiCatalogSearchProvider(identity, expired, expectedKeys);
    await expect(search()).resolves.toMatchObject({ status: 'success' });
    fetchMock.mockClear();
    resetWikiCatalogSearchProvider(identity, expired);
    await expect(search()).resolves.toMatchObject({ status: 'success' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(['loading', 'revisited'])('evicts an older index while keeping the %s one', async (state) => {
    const versions = ['v53', 'v54', 'v55', 'v56'] as const;
    const catalogs = await Promise.all(versions.map(async (sourceVersion) => {
      const searchRevision = catalogSearchRevisions[sourceVersion];
      const current = { searchRevision, token: searchRevision.slice('sha256:'.length) };
      const scope = { ...identity, sourceVersion };
      const { characters } = await generatedCatalogSource.loadDatasetIndex(sourceVersion);
      const keys = characters.map(({ id }) => `character:${id}`);
      return {
        search: () => getWikiCatalogSearchProvider(scope, current, keys).search('林若悠', new AbortController().signal),
        reset: () => resetWikiCatalogSearchProvider(scope, current),
      };
    }));
    const started = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (state === 'loading' && String(url).includes('/v53/search/characters.orama.')) {
        started.resolve();
        await release.promise;
      }
      return routeResponse(url);
    });
    vi.stubGlobal('fetch', fetchMock);
    try {
      const [first, second, third, fourth] = catalogs;
      const loading = first!.search();
      await (state === 'loading' ? started.promise : loading);
      await second!.search();
      await third!.search();
      if (state === 'revisited') await first!.search();
      await fourth!.search();
      const joined = first!.search();
      release.resolve();
      await expect(joined).resolves.toMatchObject({ status: 'success', provider: 'orama' });
      await loading;
      await second!.search();
      const indexes = fetchMock.mock.calls.map(([url]) => String(url)).filter((url) => url.includes('characters.orama.'));
      expect(indexes.filter((url) => url.includes('/v53/'))).toHaveLength(1);
      expect(indexes.filter((url) => url.includes('/v54/'))).toHaveLength(2);
    } finally {
      release.resolve();
      for (const catalog of catalogs) catalog.reset();
    }
  });

  it('finds exact and substring compound-surname character titles', async () => {
    vi.stubGlobal('fetch', vi.fn(routeResponse));
    const provider = getWikiCatalogSearchProvider(identity, session, expectedKeys);

    const signal = new AbortController().signal;
    const exact = await provider.search('公孙清', signal);
    const substring = await provider.search('孙清', signal);

    expect(exact).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:237', matchTier: 0 }),
      ]),
    });
    expect(substring).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:237', matchTier: 1 }),
      ]),
    });
  });

  it('sticks to the current revision substring fallback after primary failure', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => (
      String(input).includes('characters.orama.')
        ? Response.json({ invalid: true })
        : routeResponse(input)
    ));
    vi.stubGlobal('fetch', fetchMock);
    const provider = getWikiCatalogSearchProvider(identity, session, expectedKeys);

    const first = await provider.search('林若悠', new AbortController().signal);
    const second = await provider.search('林若悠', new AbortController().signal);

    expect(first).toMatchObject({ status: 'success', provider: 'substring' });
    expect(second).toMatchObject({ status: 'success', provider: 'substring' });
    expect(fetchMock.mock.calls.filter(([url]) => (
      String(url).includes('characters.orama.')
    ))).toHaveLength(1);
    // Two answers without the index are one failure.
    expect(sent).toEqual([expect.objectContaining({
      operation: 'catalog_data_read', details: expect.objectContaining({ degraded: true, scope: 'characters' }),
    })]);
  });

  it('answers with the server failure of the documents and keeps the index failure beside it', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) => (
      /characters\.(?:orama|legacy)\./u.test(String(input))
        ? new Response(null, { status: 503, headers: { 'X-DaoYuan-Failure-Id': '0198c0de-0000-4000-8000-000000000001' } })
        : routeResponse(input)
    )));

    const outcome = await getWikiCatalogSearchProvider(identity, session, expectedKeys)
      .search('林若悠', new AbortController().signal);

    expect(outcome).toMatchObject({
      status: 'unavailable',
      error: { reason: 'http-status', status: 503, failureId: '0198c0de-0000-4000-8000-000000000001' },
    });
    expect(readRelatedFailures((outcome as { error: unknown }).error)).toEqual([expect.objectContaining({ reason: 'http-status' })]);
    // The surface that shows the outcome reports it.
    expect(sent).toEqual([]);
  });

  it('does not request fallback for stale resources or zero hits', async () => {
    const staleFetch = vi.fn(async () => new Response(null, { status: 410 }));
    vi.stubGlobal('fetch', staleFetch);
    const staleProvider = getWikiCatalogSearchProvider(identity, session, expectedKeys);
    await expect(staleProvider.search(
      '林若悠',
      new AbortController().signal,
    )).resolves.toMatchObject({
      status: 'unavailable',
      reason: 'stale-resource',
    });
    expect(staleFetch).toHaveBeenCalledTimes(1);

    resetWikiCatalogSearchProvider(identity, session);
    const validFetch = vi.fn(routeResponse);
    vi.stubGlobal('fetch', validFetch);
    const provider = getWikiCatalogSearchProvider(identity, session, expectedKeys);
    const result = await provider.search(
      'qzxvbnmasdfghjkl',
      new AbortController().signal,
    );
    expect(result).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: [],
    });
    expect(validFetch.mock.calls.some(([url]) => (
      String(url).includes('characters.legacy.')
    ))).toBe(false);
  });

  it.each([false, true])('rejects a same-size set with different page keys (cache warmed: %s)', async (warm) => {
    vi.stubGlobal('fetch', vi.fn(routeResponse));
    if (warm) {
      const valid = getWikiCatalogSearchProvider(identity, session, expectedKeys);
      expect((await valid.search('林若悠', new AbortController().signal)).status).toBe('success');
    }
    const wrongKeys = ['character:999999', ...expectedKeys.slice(1)];
    const provider = getWikiCatalogSearchProvider(identity, session, wrongKeys);
    await expect(provider.search('林若悠', new AbortController().signal)).resolves.toMatchObject({ status: 'unavailable', reason: 'provider-failed' });
  });

});
