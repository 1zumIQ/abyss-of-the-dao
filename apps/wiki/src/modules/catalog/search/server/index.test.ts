// @vitest-environment node

import { catalogSearchRevisions } from '@daoyuan/catalog-data/search-metadata';
import { describe, expect, it } from 'vitest';

import { getCatalogSearchResourceResponse } from './index';

const revision = catalogSearchRevisions.v53.slice('sha256:'.length);

describe('Catalog search resource routes', () => {
  it.each([
    `manifest.${revision}.json`,
    `characters.orama.${revision}.json`,
    `characters.legacy.${revision}.json`,
    `lore.orama.${revision}.json`,
    `lore.legacy.${revision}.json`,
    `fortunes.orama.${revision}.json`,
    `fortunes.legacy.${revision}.json`,
  ])('serves immutable verified resource %s', async (resource) => {
    const response = await getCatalogSearchResourceResponse('v53', resource);

    expect(response.status).toBe(200);
    expect(response.headers.get('Cache-Control')).toBe(
      'public, max-age=31536000, immutable, no-transform',
    );
    expect(response.headers.get('CDN-Cache-Control')).toBe(
      'public, max-age=31536000, immutable, no-transform',
    );
    expect(response.headers.get('ETag')).toMatch(/^"sha256:[a-f0-9]{64}"$/u);
    expect(response.headers.has('Content-Length')).toBe(false);
  });

  it('distinguishes stale locators from malformed resources', async () => {
    const stale = await getCatalogSearchResourceResponse(
      'v53',
      `manifest.${'0'.repeat(64)}.json`,
    );
    const malformed = await getCatalogSearchResourceResponse(
      'v53',
      'manifest.latest.json',
    );

    expect(stale.status).toBe(410);
    expect(malformed.status).toBe(404);
    expect(stale.headers.get('Cache-Control')).toBe('no-store');
    expect(malformed.headers.get('Cache-Control')).toBe('no-store');
  });
});
