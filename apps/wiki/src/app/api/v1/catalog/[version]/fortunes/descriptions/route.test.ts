import { PUBLISHED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { fortuneDescriptionsCodec } from '@/features/fortune/contracts';
import { WIKI_CATALOG_PROJECTION_REVISION_HEADER } from '@/shared/catalog/projection-contracts';
import { createWikiCatalogProjectionResource } from '@/shared/catalog/projection-resource';

const { getFortuneDescriptionsResource } = vi.hoisted(() => ({
  getFortuneDescriptionsResource: vi.fn(),
}));

vi.mock('@/features/fortune/data', () => ({
  getFortuneDescriptionsResource,
}));

vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));

vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new Error('NEXT_NOT_FOUND');
    },
  });
});

import {
  dynamic,
  dynamicParams,
  generateStaticParams,
  GET,
  revalidate,
} from './route';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';

beforeEach(() => {
  getFortuneDescriptionsResource.mockReset();
});

describe('Fortune descriptions Route Handler', () => {
  it('is closed to unregistered params and statically generates published versions', async () => {
    expect(dynamic).toBe('force-static');
    expect(dynamicParams).toBe(false);
    expect(revalidate).toBe(31_536_000);
    expect(generateStaticParams()).toEqual(
      PUBLISHED_VERSION_KEYS.map((version) => ({ version })),
    );
    await expect(GET(
      new Request('https://example.test/api/v1/catalog/v1/fortunes/descriptions'),
      { params: Promise.resolve({ version: 'v1' }) },
    )).rejects.toThrow('NEXT_NOT_FOUND');
    expect(getFortuneDescriptionsResource).not.toHaveBeenCalled();
  });

  it('writes only the current browser-safe Envelope', async () => {
    const data = {
      sourceVersion: 'v52' as const,
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    };
    const resource = createWikiCatalogProjectionResource(fortuneDescriptionsCodec, data);
    getFortuneDescriptionsResource.mockResolvedValue(resource);

    const response = await GET(
      new Request('https://example.test/api/v1/catalog/v52/fortunes/descriptions'),
      { params: Promise.resolve({ version: 'v52' }) },
    );

    expect(getFortuneDescriptionsResource).toHaveBeenCalledWith('v52');
    expect(response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER))
      .toBe(resource.revision);
    expect(fortuneDescriptionsCodec.decode(await response.json())).toEqual(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      }),
    );
  });
});
