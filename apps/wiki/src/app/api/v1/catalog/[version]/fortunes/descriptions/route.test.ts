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

import { GET } from './route';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';

beforeEach(() => {
  getFortuneDescriptionsResource.mockReset();
});

describe('Fortune descriptions Route Handler', () => {
  it('rejects unregistered versions without reading descriptions', async () => {
    await expect(GET(
      new Request('https://example.test/api/v1/catalog/v1/fortunes/descriptions'),
      { params: Promise.resolve({ version: 'v1' }) },
    )).rejects.toThrow('NEXT_NOT_FOUND');
    expect(getFortuneDescriptionsResource).not.toHaveBeenCalled();
  });

  it('only admits a response whose digest matches the URL', async () => {
    const data = {
      sourceVersion: 'v52' as const,
      generatedAt: GENERATED_AT,
      descriptions: [{ id: 1, description: '大吉' }],
    };
    const resource = createWikiCatalogProjectionResource(fortuneDescriptionsCodec, data);
    getFortuneDescriptionsResource.mockResolvedValue(resource);

    const read = (search: string) => GET(
      new Request(`https://example.test/api/v1/catalog/v52/fortunes/descriptions${search}`),
      { params: Promise.resolve({ version: 'v52' }) },
    );
    const response = await read(`?revision=${encodeURIComponent(resource.revision)}`);

    expect(getFortuneDescriptionsResource).toHaveBeenCalledWith('v52');
    expect(response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER))
      .toBe(resource.revision);
    expect(response.headers.get('CDN-Cache-Control')).toContain('immutable');
    expect(fortuneDescriptionsCodec.decode(await response.json())).toEqual(
      fortuneDescriptionsCodec.encode({
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        descriptions: [{ id: 1, description: '大吉' }],
      }),
    );
    const stale = await read(`?revision=sha256:${'0'.repeat(64)}`);
    expect(stale.status).toBe(410);
    expect(stale.headers.get('CDN-Cache-Control')).toBe('no-store');
    const current = await read('');
    expect(current.status).toBe(200);
    expect(current.headers.get('Cache-Control')).toBe('no-store');
  });
});
