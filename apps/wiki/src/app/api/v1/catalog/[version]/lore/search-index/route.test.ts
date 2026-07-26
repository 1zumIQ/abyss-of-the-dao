import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  loreSearchIndexCodec,
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
} from '@/modules/catalog/client-data/domain';

const { getLoreSearchIndexResource } = vi.hoisted(() => ({
  getLoreSearchIndexResource: vi.fn(),
}));

vi.mock('@/modules/catalog/lore/query', () => ({
  getLoreSearchIndexResource,
}));

import {
  dynamic,
  dynamicParams,
  generateStaticParams,
  GET,
} from './route';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'a'.repeat(64)}`;

beforeEach(() => {
  getLoreSearchIndexResource.mockReset();
});

describe('Lore search-index Route Handler', () => {
  it('is closed to unregistered params and statically generates published versions', () => {
    expect(dynamic).toBe('force-static');
    expect(dynamicParams).toBe(false);
    expect(generateStaticParams()).toEqual(
      PUBLISHED_VERSION_KEYS.map((version) => ({ version })),
    );
  });

  it('writes only the current browser-safe Envelope', async () => {
    const data = {
      sourceVersion: 'v52' as const,
      generatedAt: GENERATED_AT,
      entries: [{ id: 1, searchText: '道源' }],
    };
    getLoreSearchIndexResource.mockResolvedValue({
      data,
      envelope: loreSearchIndexCodec.encode(data),
      revision: REVISION,
    });

    const response = await GET(
      new Request('https://example.test/api/v1/catalog/v52/lore/search-index'),
      { params: Promise.resolve({ version: 'v52' }) },
    );

    expect(getLoreSearchIndexResource).toHaveBeenCalledWith('v52');
    expect(response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER))
      .toBe(REVISION);
    expect(loreSearchIndexCodec.decode(await response.json())).toEqual(
      loreSearchIndexCodec.encode({
        sourceVersion: 'v52',
        generatedAt: GENERATED_AT,
        entries: [{ id: 1, searchText: '道源' }],
      }),
    );
  });
});
