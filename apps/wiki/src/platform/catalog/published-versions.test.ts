// @vitest-environment node

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_VERSION_KEY, PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { builtinWikiDatasetId } from '@daoyuan/content/wiki-dataset/identity';
import {
  WikiDatasetUnavailableError,
  type PinnedWikiCatalog,
  type PinnedWikiDataset,
  type WikiDatasetReader,
} from '@daoyuan/data/dataset-reader';

const cacheLife = vi.hoisted(() => vi.fn());
vi.mock('next/cache', () => ({ cacheLife }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  });
});

import { listedVersionKeys } from './listed-versions';
import { createPublishedVersions } from './published-versions';

/** A reader whose catalog lists the given Dataset IDs; `manifestLoads` counts manifest reads. */
function readerListing(datasetIds: readonly string[]) {
  const manifestLoads: string[] = [];
  const catalog = {
    datasets: datasetIds.map((datasetId) => ({ datasetId })),
    async dataset(datasetId: string) {
      if (!datasetIds.includes(datasetId)) return null;
      manifestLoads.push(datasetId);
      return { datasetId } as unknown as PinnedWikiDataset;
    },
  } as unknown as PinnedWikiCatalog;
  const reader: Pick<WikiDatasetReader, 'catalog'> = { catalog: async () => catalog };
  return { reader, manifestLoads };
}

beforeEach(() => {
  cacheLife.mockReset();
});

describe('the registered and published version rule', () => {
  it('lists registered versions the catalog lists, in registration order, ignoring others', () => {
    expect(listedVersionKeys({ datasets: [
      { datasetId: 'builtin:v55' },
      { datasetId: 'workshop:7' },
      { datasetId: 'builtin:v49' },
      { datasetId: 'builtin:v99' },
    ] } as unknown as PinnedWikiCatalog)).toEqual(['v49', 'v55']);
  });

  it('normalizes the route segment of a listed version', async () => {
    const versions = createPublishedVersions(readerListing(['builtin:v53']).reader);
    await expect(versions.require('V53')).resolves.toBe('v53');
  });

  it('answers an unregistered version with a 404 kept out of the response cache', async () => {
    const { reader, manifestLoads } = readerListing(['builtin:v55']);
    await expect(createPublishedVersions(reader).require('v99')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).toHaveBeenCalledWith({ stale: 0, revalidate: 0, expire: 0 });
    expect(manifestLoads).toEqual([]);
  });

  it('answers a registered version the catalog does not list with a stored 404', async () => {
    const { reader, manifestLoads } = readerListing(['builtin:v54', 'builtin:v55']);
    const versions = createPublishedVersions(reader);

    await expect(versions.list()).resolves.toEqual(['v54', 'v55']);
    await expect(versions.require('v53')).rejects.toThrow('NEXT_NOT_FOUND');
    expect(cacheLife).not.toHaveBeenCalled();
    await expect(versions.require('v55')).resolves.toBe('v55');
    expect(manifestLoads).toEqual(['builtin:v55']);
  });

  it('leaves a version the route already rejects to that route in a static-route layout', async () => {
    const { reader, manifestLoads } = readerListing(['builtin:v55']);
    const versions = createPublishedVersions(reader);
    await expect(versions.ofStaticRoute('v99')).resolves.toBeNull();
    await expect(versions.ofStaticRoute('v55')).resolves.toBe('v55');
    expect(cacheLife).not.toHaveBeenCalled();
    expect(manifestLoads).toEqual(['builtin:v55']);
    // Registered but unlisted is this layout's own stored 404.
    await expect(createPublishedVersions(reader).ofStaticRoute('v53')).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('fails with the retryable error when the catalog cannot be read', async () => {
    const error = new WikiDatasetUnavailableError('Missing published value wiki:current', { key: 'wiki:current', reason: 'missing' });
    const versions = createPublishedVersions({ catalog: async () => { throw error; } });

    await expect(versions.require('v55')).rejects.toBe(error);
    await expect(versions.ofStaticRoute('v55')).rejects.toBe(error);
    await expect(versions.list()).rejects.toBe(error);
  });

  it('lands on a published preference, else the default, else the newest published version', async () => {
    const all = createPublishedVersions(readerListing(PUBLISHED_VERSION_KEYS.map(builtinWikiDatasetId)).reader);
    await expect(all.landing('v49')).resolves.toBe('v49');
    await expect(all.landing('latest')).resolves.toBe(DEFAULT_VERSION_KEY);
    await expect(all.landing(undefined)).resolves.toBe(DEFAULT_VERSION_KEY);

    const older = createPublishedVersions(readerListing(['builtin:v50', 'builtin:v52']).reader);
    await expect(older.landing('v49')).resolves.toBe('v52');
    await expect(older.landing('v50')).resolves.toBe('v50');
  });
});
