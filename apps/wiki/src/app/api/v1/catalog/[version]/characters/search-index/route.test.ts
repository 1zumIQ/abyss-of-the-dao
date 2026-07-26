import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  gallerySearchIndexCodec,
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
} from '@/modules/catalog/client-data/domain';

const { getGallerySearchIndexResource } = vi.hoisted(() => ({
  getGallerySearchIndexResource: vi.fn(),
}));

vi.mock('@/modules/catalog/gallery/server', () => ({
  getGallerySearchIndexResource,
}));

import {
  dynamic,
  dynamicParams,
  generateStaticParams,
  GET,
} from './route';

const GENERATED_AT = '2026-07-16T11:36:40.000Z';
const REVISION = `sha256:${'c'.repeat(64)}`;

beforeEach(() => {
  getGallerySearchIndexResource.mockReset();
});

describe('Gallery search-index Route Handler', () => {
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
      entries: [{ id: 2, searchText: '林若悠 空明幻体' }],
    };
    const envelope = gallerySearchIndexCodec.encode(data);
    getGallerySearchIndexResource.mockResolvedValue({
      data,
      envelope,
      revision: REVISION,
    });

    const response = await GET(
      new Request(
        'https://example.test/api/v1/catalog/v52/characters/search-index',
      ),
      { params: Promise.resolve({ version: 'v52' }) },
    );
    const body: unknown = await response.json();

    expect(getGallerySearchIndexResource).toHaveBeenCalledWith('v52');
    expect(response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER))
      .toBe(REVISION);
    expect(body).toEqual(envelope);
    expect(gallerySearchIndexCodec.decode(body)).toEqual(envelope);
  });
});
