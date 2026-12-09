// @vitest-environment node

import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { generatedCatalogSearchAssets } from '@daoyuan/data/testing/search-assets';
import { createRevisionSearchResourceLocator } from '@/shared/testing/revision-search-locator';
import {
  getCatalogSearchResourceResponse as respond,
  getSearchResourceResponse,
  type CatalogSearchAssets,
} from './search-http';

const revision = catalogSearchRevisions.v53.slice('sha256:'.length);
const assets = { manifestOnly: false };
const searchAssets: CatalogSearchAssets = {
  loadSearchRevision: generatedCatalogSearchAssets.loadSearchRevision,
  loadManifest: generatedCatalogSearchAssets.loadManifest,
  loadArtifact: (...input) => {
    if (assets.manifestOnly) throw new Error('Conditional search response must not read the artifact');
    return generatedCatalogSearchAssets.loadArtifact(...input);
  },
};
const loadCatalogSearchManifest = (version: 'v53') => searchAssets.loadManifest(version);
const locate = createRevisionSearchResourceLocator(searchAssets);
const getCatalogSearchResourceResponse = (version: unknown, resource: unknown, request?: Request) => (
  respond(locate, version, resource, request)
);

afterEach(() => { assets.manifestOnly = false; });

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

  it.each([
    ['GET', 'lore.orama', 'weak'],
    ['HEAD', 'lore.orama', 'weak'],
    ['GET', 'manifest', 'exact'],
    ['GET', 'lore.orama', 'list'],
    ['GET', 'lore.orama', 'wildcard'],
  ] as const)('answers %s %s %s validators from verified metadata alone', async (method, name, comparison) => {
    const { manifest, resource } = await loadCatalogSearchManifest('v53');
    assets.manifestOnly = true;
    const sha256 = name === 'manifest'
      ? resource.sha256
      : manifest.data.scopes.lore.artifacts.orama.sha256;
    const etag = `"${sha256}"`;
    const validators = { exact: etag, weak: `W/${etag}`, list: `"other,tag", W/${etag}`, wildcard: '*' };
    const response = await getCatalogSearchResourceResponse(
      'v53', `${name}.${revision}.json`,
      new Request('https://wiki.test/search', { method, headers: { 'If-None-Match': validators[comparison] } }),
    );
    expect(response.status).toBe(304);
    expect(await response.text()).toBe('');
    expect(response.headers.get('ETag')).toBe(etag);
    expect(response.headers.get('Cache-Control')).toBe('public, max-age=31536000, immutable, no-transform');
    expect(response.headers.get('CDN-Cache-Control')).toBe(response.headers.get('Cache-Control'));
  });

  it('returns the verified representation for nonmatching or malformed validators', async () => {
    const name = `fortunes.legacy.${revision}.json`;
    const original = await getCatalogSearchResourceResponse('v53', name);
    const etag = original.headers.get('ETag')!;
    const body = await original.text();
    for (const validator of ['"other"', `${etag}, bogus`]) {
      const response = await getCatalogSearchResourceResponse('v53', name, new Request('https://wiki.test/search', {
        headers: { 'If-None-Match': validator },
      }));
      expect(response.status).toBe(200);
      expect(response.headers.get('ETag')).toBe(etag);
      expect(await response.text()).toBe(body);
    }
  });

  it('evaluates strong If-Match before a matching If-None-Match', async () => {
    const { manifest } = await loadCatalogSearchManifest('v53');
    const etag = `"${manifest.data.scopes.lore.artifacts.orama.sha256}"`;
    assets.manifestOnly = true;

    for (const ifMatch of ['"other"', `W/${etag}`, etag]) {
      const response = await getCatalogSearchResourceResponse('v53', `lore.orama.${revision}.json`, new Request('https://wiki.test/search', {
        headers: { 'If-Match': ifMatch, 'If-None-Match': etag },
      }));
      expect(response.status).toBe(ifMatch === etag ? 304 : 412);
      expect(await response.text()).toBe('');
      if (response.status === 412) expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
  });

  it('returns bodyless HEAD metadata for a nonmatching validator', async () => {
    const name = `manifest.${revision}.json`;
    const head = await getCatalogSearchResourceResponse('v53', name, new Request('https://wiki.test/search', {
      method: 'HEAD', headers: { 'If-None-Match': '"other"' },
    }));
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
  });

  it.each([
    ['v999', `manifest.${revision}.json`, 404],
    ['v53', `unknown.orama.${revision}.json`, 404],
    ['v53', `lore.orama.${'0'.repeat(64)}.json`, 410],
  ])('validates %s/%s before a wildcard conditional result', async (version, resource, status) => {
    const response = await getCatalogSearchResourceResponse(version, resource, new Request('https://wiki.test/search', {
      headers: { 'If-None-Match': '*' },
    }));
    expect(response.status).toBe(status);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(response.headers.has('ETag')).toBe(false);
  });

  it('serves a Dataset\'s resources by token alone and answers a scope it does not have 404 unlocated', async () => {
    const locate = vi.fn(async (token: string) => (token === revision ? {
      loadManifest: () => loadCatalogSearchManifest('v53'),
      loadArtifact: (scope: string, kind: 'orama' | 'legacy', request?: Request, manifest?: Parameters<CatalogSearchAssets['loadArtifact']>[4]) => (
        searchAssets.loadArtifact('v53', scope as 'lore', kind, request, manifest)
      ),
    } : 410 as const));
    const acceptsScope = (scope: string) => scope === 'characters' || scope === 'lore';

    const lore = await getSearchResourceResponse(locate, acceptsScope, `lore.orama.${revision}.json`);
    const builtin = await getCatalogSearchResourceResponse('v53', `lore.orama.${revision}.json`);
    expect(lore.status).toBe(200);
    expect(Object.fromEntries(lore.headers)).toEqual(Object.fromEntries(builtin.headers));
    expect((await getSearchResourceResponse(locate, acceptsScope, `lore.orama.${'0'.repeat(64)}.json`)).status).toBe(410);

    locate.mockClear();
    const foreign = await getSearchResourceResponse(locate, acceptsScope, `fortunes.orama.${revision}.json`);
    expect(foreign.status).toBe(404);
    expect(foreign.headers.get('Cache-Control')).toBe('no-store');
    expect(locate).not.toHaveBeenCalled();
  });
});
