import 'server-only';

import { createHealthzHandler } from '@daoyuan/monitoring/server';
import { NextRequest } from 'next/server';
import { describe, expect, it } from 'vitest';

import {
  parseWikiProviderAssetOriginConfig as parseCloudflareAssetOrigin,
} from './cloudflare/assets';
import {
  createWikiProviderCacheHeaders as createCloudflareCacheHeaders,
  WIKI_MONITORING_CACHE_OPTIONS as CLOUDFLARE_MONITORING_OPTIONS,
} from './cloudflare/cache-headers';
import {
  handleWikiProviderZoneRequest as handleCloudflareZoneRequest,
} from './cloudflare/zone-proxy';
import {
  parseWikiProviderAssetOriginConfig as parseVercelAssetOrigin,
} from './vercel/assets';
import {
  createWikiProviderCacheHeaders as createVercelCacheHeaders,
  WIKI_MONITORING_CACHE_OPTIONS as VERCEL_MONITORING_OPTIONS,
} from './vercel/cache-headers';
import {
  handleWikiProviderZoneRequest as handleVercelZoneRequest,
} from './vercel/zone-proxy';

describe('Wiki provider leaf contracts', () => {
  it('emits only the selected CDN headers', () => {
    expect(createCloudflareCacheHeaders(
      'public, s-maxage=11',
      'applause',
    )).toEqual({
      'Cache-Tag': 'applause',
      'Cloudflare-CDN-Cache-Control': 'public, s-maxage=11',
    });

    expect(createVercelCacheHeaders(
      'public, s-maxage=11',
      'applause',
    )).toEqual({
      'Vercel-CDN-Cache-Control': 'public, s-maxage=11',
      'Vercel-Cache-Tag': 'applause',
    });

    const cloudflareHealth = createHealthzHandler({
      ...CLOUDFLARE_MONITORING_OPTIONS,
      component: 'wiki-runtime',
      zone: 'wiki',
    })();
    expect(cloudflareHealth.headers.get(
      'Cloudflare-CDN-Cache-Control',
    )).toBe('no-store');
    expect(cloudflareHealth.headers.has(
      'Vercel-CDN-Cache-Control',
    )).toBe(false);

    const vercelHealth = createHealthzHandler({
      ...VERCEL_MONITORING_OPTIONS,
      component: 'wiki-runtime',
      zone: 'wiki',
    })();
    expect(vercelHealth.headers.get(
      'Vercel-CDN-Cache-Control',
    )).toBe('no-store');
    expect(vercelHealth.headers.has(
      'Cloudflare-CDN-Cache-Control',
    )).toBe(false);
  });

  it('reads only the selected asset origin', () => {
    const environment = {
      DAOYUAN_ENVIRONMENT: 'preview',
      VERCEL_ENV: 'preview',
      DAOYUAN_ASSET_ORIGIN: 'https://cloudflare-assets.example',
      NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://vercel-assets.example',
    };

    expect(parseCloudflareAssetOrigin(environment).origin)
      .toBe('https://cloudflare-assets.example');
    expect(parseVercelAssetOrigin(environment).origin)
      .toBe('https://vercel-assets.example');
  });

  it('fails closed only for Cloudflare zone paths', () => {
    const request = new NextRequest(
      'https://wiki.example/workshop/catalog',
    );
    const cloudflare = handleCloudflareZoneRequest(request);
    const vercel = handleVercelZoneRequest(request);

    expect(cloudflare.status).toBe(404);
    expect(cloudflare.headers.get('Cache-Control')).toBe('no-store');
    expect(vercel.headers.get('x-middleware-next')).toBe('1');
  });
});
