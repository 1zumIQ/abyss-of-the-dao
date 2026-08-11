// @vitest-environment node

import { webcrypto } from 'node:crypto';
import { loadDatasetIndex } from '@daoyuan/catalog-data/server';
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { getCatalogSearchResourceResponse } from '../server';
import {
  getWikiCatalogSearchProvider,
  resetWikiCatalogSearchProvider,
  type CatalogSearchIdentity,
} from './provider';

let identity: CatalogSearchIdentity;
let expectedKeys: string[];

beforeAll(async () => {
  const index = await loadDatasetIndex('v53');
  identity = {
    sourceVersion: 'v53',
    generatedAt: index.generatedAt,
    scope: 'characters',
  };
  expectedKeys = index.characters.map(({ id }) => `character:${id}`);
});

beforeEach(() => {
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);
});

afterEach(() => {
  resetWikiCatalogSearchProvider(identity);
  vi.unstubAllGlobals();
});

async function routeResponse(input: RequestInfo | URL): Promise<Response> {
  const url = new URL(String(input), 'https://wiki.test');
  const segments = url.pathname.split('/');
  return getCatalogSearchResourceResponse(segments.at(-3), segments.at(-1));
}

describe('Wiki Catalog browser search provider', () => {
  it('loads and validates the native snapshot before searching', async () => {
    const fetchMock = vi.fn(routeResponse);
    vi.stubGlobal('fetch', fetchMock);
    const provider = getWikiCatalogSearchProvider(identity, expectedKeys);

    const result = await provider.search('林若悠', new AbortController().signal);

    expect(result).toMatchObject({
      status: 'success',
      provider: 'orama',
      hits: expect.arrayContaining([
        expect.objectContaining({ key: 'character:2', matchTier: 0 }),
      ]),
    });
    expect(fetchMock.mock.calls.some(([url]) => (
      String(url).includes('characters.legacy.')
    ))).toBe(false);
  });

  it('finds exact and substring compound-surname character titles', async () => {
    vi.stubGlobal('fetch', vi.fn(routeResponse));
    const provider = getWikiCatalogSearchProvider(identity, expectedKeys);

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
    const provider = getWikiCatalogSearchProvider(identity, expectedKeys);

    const first = await provider.search('林若悠', new AbortController().signal);
    const second = await provider.search('林若悠', new AbortController().signal);

    expect(first).toMatchObject({ status: 'success', provider: 'substring' });
    expect(second).toMatchObject({ status: 'success', provider: 'substring' });
    expect(fetchMock.mock.calls.filter(([url]) => (
      String(url).includes('characters.orama.')
    ))).toHaveLength(1);
  });

  it('does not request fallback for stale resources or zero hits', async () => {
    const staleFetch = vi.fn(async () => new Response(null, { status: 410 }));
    vi.stubGlobal('fetch', staleFetch);
    const staleProvider = getWikiCatalogSearchProvider(identity, expectedKeys);
    await expect(staleProvider.search(
      '林若悠',
      new AbortController().signal,
    )).resolves.toEqual({
      status: 'unavailable',
      reason: 'stale-resource',
    });
    expect(staleFetch).toHaveBeenCalledTimes(1);

    resetWikiCatalogSearchProvider(identity);
    const validFetch = vi.fn(routeResponse);
    vi.stubGlobal('fetch', validFetch);
    const provider = getWikiCatalogSearchProvider(identity, expectedKeys);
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
});
