import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';

import { fortuneDescriptionsCodec } from '@/features/fortune/contracts';
import { WIKI_CATALOG_PROJECTION_REVISION_HEADER } from '@/shared/catalog/projection-contracts';
import {
  createWikiCatalogProjectionResource,
  createWikiCatalogProjectionResponse,
} from './projection-resource';

const IDENTITY = {
  sourceVersion: 'v52' as const,
  generatedAt: '2026-07-16T11:36:40.000Z',
};

describe('Wiki catalog projection server boundary', () => {
  it('derives a stable revision from the encoded Envelope content', () => {
    const first = createWikiCatalogProjectionResource(
      fortuneDescriptionsCodec,
      {
        ...IDENTITY,
        descriptions: [{ id: 1, description: '大吉' }],
      },
    );
    const sameContent = createWikiCatalogProjectionResource(
      fortuneDescriptionsCodec,
      {
        generatedAt: IDENTITY.generatedAt,
        descriptions: [{ description: '大吉', id: 1 }],
        sourceVersion: IDENTITY.sourceVersion,
      },
    );
    const changed = createWikiCatalogProjectionResource(
      fortuneDescriptionsCodec,
      {
        ...IDENTITY,
        descriptions: [{ id: 1, description: '大凶' }],
      },
    );

    expect(first.revision).toMatch(/^sha256:[\da-f]{64}$/u);
    expect(sameContent.revision).toBe(first.revision);
    expect(changed.revision).not.toBe(first.revision);
  });

  it('emits the revision header and closes the writer byte budget', async () => {
    const resource = createWikiCatalogProjectionResource(
      fortuneDescriptionsCodec,
      {
        ...IDENTITY,
        descriptions: [{ id: 1, description: '大吉' }],
      },
    );
    const response = createWikiCatalogProjectionResponse(resource);

    expect(response.headers.get(WIKI_CATALOG_PROJECTION_REVISION_HEADER))
      .toBe(resource.revision);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=31536000, s-maxage=31536000, immutable',
    );
    const body = await response.text();
    expect(response.headers.get('Content-Length')).toBe(String(Buffer.byteLength(body)));
    expect(response.headers.get('ETag')).toBe(`W/"${resource.revision}"`);
    expect(JSON.parse(body)).toEqual(resource.envelope);
    expect(`sha256:${createHash('sha256').update(body).digest('hex')}`).toBe(resource.revision);

    const oversized = createWikiCatalogProjectionResource(
      fortuneDescriptionsCodec,
      {
        ...IDENTITY,
        descriptions: Array.from({ length: 8 }, (_, id) => ({
          id,
          description: '\0'.repeat(64 * 1_024),
        })),
      },
    );
    expect(() => createWikiCatalogProjectionResponse(oversized))
      .toThrow('exceeds the browser response budget');
  });
});
