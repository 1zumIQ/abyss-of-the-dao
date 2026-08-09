import 'server-only';

import { createHealthzHandler } from '@daoyuan/monitoring/server';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  parseWikiProviderAssetOriginConfig as parseCloudflareAssetOrigin,
} from './cloudflare/assets';
import {
  parseWikiProviderFontOriginConfig as parseCloudflareFontOrigin,
} from './cloudflare/fonts';
import {
  createWikiProviderCacheHeaders as createCloudflareCacheHeaders,
  WIKI_MONITORING_CACHE_OPTIONS as CLOUDFLARE_MONITORING_OPTIONS,
} from './cloudflare/cache-headers';
import {
  rejectDirectCatalogSearchAssetRequest,
} from '#wiki/provider/catalog-search';
import {
  serveCharacterRegistryAsset,
} from '#wiki/provider/character-registry-asset';
import {
  rejectDirectModalRouteRequest,
} from '#wiki/provider/modal-route-boundary';
import {
  rejectMissingStaticAssetRequest,
} from '#wiki/provider/static-asset-boundary';
import {
  createWikiProviderRankingCache as createCloudflareRankingCache,
} from './cloudflare/ranking-cache';
import {
  readProviderDeploymentOrigins as readCloudflareDeploymentOrigins,
  resolveProviderRequestOrigin as resolveCloudflareRequestOrigin,
  WIKI_TRUSTED_CLIENT_IP_HEADER as CLOUDFLARE_TRUSTED_CLIENT_IP_HEADER,
} from './cloudflare/request-identity';
import {
  handleWikiProviderZoneRequest as handleCloudflareZoneRequest,
} from './cloudflare/zone-proxy';
import {
  parseWikiProviderAssetOriginConfig as parseVercelAssetOrigin,
} from './vercel/assets';
import {
  parseWikiProviderFontOriginConfig as parseVercelFontOrigin,
} from './vercel/fonts';
import {
  createWikiProviderCacheHeaders as createVercelCacheHeaders,
  WIKI_MONITORING_CACHE_OPTIONS as VERCEL_MONITORING_OPTIONS,
} from './vercel/cache-headers';
import {
  readProviderDeploymentOrigins as readVercelDeploymentOrigins,
  resolveProviderRequestOrigin as resolveVercelRequestOrigin,
  WIKI_TRUSTED_CLIENT_IP_HEADER as VERCEL_TRUSTED_CLIENT_IP_HEADER,
} from './vercel/request-identity';
import {
  handleWikiProviderZoneRequest as handleVercelZoneRequest,
} from './vercel/zone-proxy';

describe('Wiki provider leaf contracts', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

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

  it('reads only the selected font origin', () => {
    const environment = {
      DAOYUAN_ENVIRONMENT: 'preview',
      VERCEL_ENV: 'preview',
      DAOYUAN_FONT_ORIGIN: 'https://cloudflare-fonts.example',
      NEXT_PUBLIC_FONT_CDN_BASE_URL: 'https://vercel-fonts.example',
    };

    expect(parseCloudflareFontOrigin(environment).origin)
      .toBe('https://cloudflare-fonts.example');
    expect(parseVercelFontOrigin(environment).origin)
      .toBe('https://vercel-fonts.example');
  });

  it('fails closed only for Cloudflare zone paths', async () => {
    const request = new NextRequest(
      'https://wiki.example/workshop/catalog',
    );
    const cloudflare = await handleCloudflareZoneRequest(request);
    const vercel = handleVercelZoneRequest(request);

    expect(cloudflare.status).toBe(404);
    expect(cloudflare.headers.get('Cache-Control')).toBe('no-store');
    expect(vercel.headers.get('x-middleware-next')).toBe('1');
  });

  it('serves the character registry through the assets binding with open CORS', async () => {
    const assetFetch = vi.fn(async (_request: Request) => new Response(
      '{"schemaVersion":1,"characters":{"林若悠":2}}',
      {
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          ETag: '"registry-abc"',
        },
      },
    ));
    const assets = { fetch: assetFetch };

    const response = await serveCharacterRegistryAsset(
      new Request('https://wiki.example/applause-character-registry.json', {
        headers: { Origin: 'https://consumer.example' },
      }),
      assets,
    );

    expect(response).not.toBeNull();
    expect(response?.status).toBe(200);
    expect(assetFetch).toHaveBeenCalledTimes(1);
    expect(assetFetch.mock.calls[0]?.[0]).toBeInstanceOf(Request);
    expect(response?.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response?.headers.get('X-Content-Type-Options')).toBe('nosniff');
    expect(response?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
    expect(response?.headers.get('Cache-Control')).toBe(
      'public, max-age=60, s-maxage=300, stale-while-revalidate=86400',
    );
    await expect(response?.text()).resolves.toBe(
      '{"schemaVersion":1,"characters":{"林若悠":2}}',
    );
  });

  it('leaves non-registry paths and write methods to the framework', async () => {
    const assetFetch = vi.fn();
    const assets = { fetch: assetFetch };

    await expect(serveCharacterRegistryAsset(
      new Request('https://wiki.example/robots.txt'),
      assets,
    )).resolves.toBeNull();
    await expect(serveCharacterRegistryAsset(
      new Request('https://wiki.example/applause-character-registry.json', {
        method: 'POST',
        body: 'unexpected-write',
      }),
      assets,
    )).resolves.toBeNull();
    expect(assetFetch).not.toHaveBeenCalled();
  });

  it('keeps Catalog search delivery assets behind the verified API route', () => {
    const privateAsset = rejectDirectCatalogSearchAssetRequest(new Request(
      'https://wiki.example/_daoyuan/catalog-search/v53/manifest.json',
    ));
    const publicRoute = rejectDirectCatalogSearchAssetRequest(new Request(
      'https://wiki.example/api/v1/catalog/v53/search/manifest.revision.json',
    ));

    expect(privateAsset?.status).toBe(404);
    expect(privateAsset?.headers.get('Cache-Control')).toBe('no-store');
    expect(privateAsset?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
    expect(publicRoute).toBeNull();
  });

  it('answers 404 for missing static assets instead of the app shell', () => {
    const missingChunk = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/_next/static/chunks/does-not-exist-ABC123.js',
    ));
    const encodedMissingChunk = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/%5Fne%78t/static/chunks/does-not-exist-ABC123.js',
    ));
    const barePrefix = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/_next/static',
    ));
    const missingModalAsset = rejectMissingStaticAssetRequest(new Request(
      `https://wiki.example/_daoyuan/catalog-modal/v53/characters/2.${'a'.repeat(64)}.json`,
    ));
    const removedDescriptor = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/_daoyuan/modal-descriptor/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0.json',
    ));
    const unknownInternalAsset = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/_daoyuan/retired/v51/page.html',
    ));
    const encodedUnknownInternalAsset = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/%5F%64aoyuan/retired/v51/page.html',
    ));
    const encodedReservedSeparator = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/_next%2Fstatic/chunks/does-not-exist-ABC123.js',
    ));
    const canonicalRoute = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/v53',
    ));
    const shareRoute = rejectMissingStaticAssetRequest(new Request(
      'https://wiki.example/share/abc',
    ));

    expect(missingChunk?.status).toBe(404);
    expect(missingChunk?.headers.get('Cache-Control')).toBe('no-store');
    expect(missingChunk?.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(missingChunk?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
    expect(encodedMissingChunk?.status).toBe(404);
    expect(barePrefix?.status).toBe(404);
    expect(missingModalAsset?.status).toBe(404);
    expect(removedDescriptor?.status).toBe(404);
    expect(unknownInternalAsset?.status).toBe(404);
    expect(encodedUnknownInternalAsset?.status).toBe(404);
    expect(encodedReservedSeparator).toBeNull();
    expect(canonicalRoute).toBeNull();
    expect(shareRoute).toBeNull();
  });

  it('keeps modal slot routes private to RSC navigation', () => {
    const currentDocument = rejectDirectModalRouteRequest(new Request(
      'https://wiki.example/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    ));
    const currentRsc = rejectDirectModalRouteRequest(new Request(
      'https://wiki.example/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { headers: { RSC: '1' } },
    ));
    const legacyRsc = rejectDirectModalRouteRequest(new Request(
      'https://wiki.example/v49/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { headers: { RSC: '1' } },
    ));
    const canonicalDocument = rejectDirectModalRouteRequest(new Request(
      'https://wiki.example/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    ));

    expect(currentDocument?.status).toBe(404);
    expect(currentDocument?.headers.get('Cache-Control')).toBe('no-store');
    expect(currentDocument?.headers.get('Cloudflare-CDN-Cache-Control')).toBe('no-store');
    expect(currentDocument?.headers.get('X-Daoyuan-Zone')).toBe('wiki');
    expect(currentRsc).toBeNull();
    expect(legacyRsc?.status).toBe(404);
    expect(canonicalDocument).toBeNull();
  });

  it('proxies enabled scripts GET requests to the configured origin', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'https://scripts.example');
    const fetchMock = vi.fn(async (_input: Request) => new Response('widget-source', {
      status: 200,
      headers: {
        'Access-Control-Allow-Origin': '*',
        'Cache-Control': 'no-store',
        Connection: 'keep-alive',
        'Set-Cookie': 'scripts-session=unexpected',
        'Transfer-Encoding': 'chunked',
        'X-Daoyuan-Zone': 'scripts',
      },
    }));
    vi.stubGlobal('fetch', fetchMock);

    const request = new NextRequest(
      'https://wiki.example/scripts/widget/v1.js?revision=abc',
      {
        headers: {
          Authorization: 'Bearer wiki-secret',
          Cookie: 'wiki-session=secret',
          'X-Fixture': 'present',
          'X-Forwarded-For': '192.0.2.1',
        },
      },
    );
    const response = await handleCloudflareZoneRequest(request);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const forwarded = fetchMock.mock.calls[0]?.[0];
    expect(forwarded?.url).toBe('https://scripts.example/scripts/widget/v1.js?revision=abc');
    expect(forwarded?.method).toBe('GET');
    expect(forwarded?.redirect).toBe('manual');
    expect(forwarded?.headers.get('X-Fixture')).toBe('present');
    expect(forwarded?.headers.get('Authorization')).toBeNull();
    expect(forwarded?.headers.get('Cookie')).toBeNull();
    expect(forwarded?.headers.get('X-Forwarded-For')).toBeNull();
    expect(forwarded?.body).toBeNull();
    expect(response.status).toBe(200);
    expect(response.headers.get('Access-Control-Allow-Origin')).toBe('*');
    expect(response.headers.get('X-Daoyuan-Zone')).toBe('scripts');
    expect(response.headers.get('Connection')).toBeNull();
    expect(response.headers.get('Set-Cookie')).toBeNull();
    expect(response.headers.get('Transfer-Encoding')).toBeNull();
    await expect(response.text()).resolves.toBe('widget-source');
  });

  it('proxies scripts HEAD requests without a request body', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'https://scripts.example');
    const fetchMock = vi.fn(async (_input: Request) => (
      new Response(null, { status: 204 })
    ));
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleCloudflareZoneRequest(
      new NextRequest('https://wiki.example/scripts-static/widget.js', {
        method: 'HEAD',
      }),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const forwarded = fetchMock.mock.calls[0]?.[0];
    expect(forwarded?.method).toBe('HEAD');
    expect(forwarded?.body).toBeNull();
    expect(response.status).toBe(204);
  });

  it('does not proxy scripts requests that are not read-only', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'https://scripts.example');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleCloudflareZoneRequest(
      new NextRequest('https://wiki.example/scripts/widget/v1.js', {
        method: 'POST',
        body: 'unexpected-write',
      }),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('allows the scripts zone origin only as a bare HTTPS or loopback origin', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'http://127.0.0.1:3002');
    const fetchMock = vi.fn(async (_input: Request) => new Response(null, { status: 204 }));
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleCloudflareZoneRequest(
      new NextRequest('https://wiki.example/scripts-static/fixture.png'),
    );

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const forwarded = fetchMock.mock.calls[0]?.[0];
    expect(forwarded?.url).toBe('http://127.0.0.1:3002/scripts-static/fixture.png');
    expect(response.status).toBe(204);
  });

  it('keeps scripts zone requests closed when the proxy is disabled or misconfigured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const cases = [
      ['false', 'https://scripts.example'],
      ['true', ''],
      ['true', 'not-a-url'],
      ['true', 'http://scripts.example'],
      ['true', 'https://scripts.example/fixtures'],
      ['true', 'https://user:pw@scripts.example'],
    ] as const;

    for (const [enabled, origin] of cases) {
      vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', enabled);
      vi.stubEnv('SCRIPTS_ZONE_ORIGIN', origin);
      const response = await handleCloudflareZoneRequest(
        new NextRequest('https://wiki.example/scripts/widget/v1.js'),
      );
      expect(response.status).toBe(404);
      expect(response.headers.get('Cache-Control')).toBe('no-store');
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never proxies workshop zone paths on Cloudflare', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'https://scripts.example');
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const response = await handleCloudflareZoneRequest(
      new NextRequest('https://wiki.example/workshop-static/app.js'),
    );

    expect(response.status).toBe(404);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('answers 502 without caching when the scripts upstream fetch fails', async () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');
    vi.stubEnv('SCRIPTS_ZONE_ORIGIN', 'https://scripts.example');
    vi.stubGlobal('fetch', vi.fn(async () => {
      throw new TypeError('fetch failed');
    }));

    const response = await handleCloudflareZoneRequest(
      new NextRequest('https://wiki.example/scripts/widget/v1.js'),
    );

    expect(response.status).toBe(502);
    expect(response.headers.get('Cache-Control')).toBe('no-store');
  });

  it('trusts only the provider-owned client IP header', () => {
    expect(VERCEL_TRUSTED_CLIENT_IP_HEADER).toBe('x-vercel-forwarded-for');
    expect(CLOUDFLARE_TRUSTED_CLIENT_IP_HEADER).toBe('cf-connecting-ip');
  });

  it('adapts Vercel proxy hosts to deployment URLs only on Vercel', () => {
    const previewEnv = {
      VERCEL_ENV: 'preview',
      VERCEL_BRANCH_URL: 'feature.example.vercel.app',
      VERCEL_URL: 'deploy-abc.vercel.app',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
    };

    expect(resolveVercelRequestOrigin('vercel.com', previewEnv))
      .toBe('https://feature.example.vercel.app');
    expect(resolveVercelRequestOrigin('www.vercel.com', {
      ...previewEnv,
      VERCEL_ENV: 'production',
    })).toBe('https://production.example.com');
    expect(resolveVercelRequestOrigin('wiki.example', previewEnv)).toBeNull();
    expect(resolveVercelRequestOrigin('vercel.com', {})).toBeNull();
    expect(resolveCloudflareRequestOrigin('vercel.com', previewEnv)).toBeNull();
  });

  it('reads deployment origins from Vercel env only on Vercel', () => {
    const env = {
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      VERCEL_BRANCH_URL: 'https://feature.example.vercel.app',
      VERCEL_URL: 'deploy-abc.vercel.app',
    };

    expect(readVercelDeploymentOrigins(env)).toEqual([
      'https://production.example.com',
      'https://feature.example.vercel.app',
      'https://deploy-abc.vercel.app',
    ]);
    expect(readVercelDeploymentOrigins({})).toEqual([]);
    expect(readCloudflareDeploymentOrigins(env)).toEqual([]);
  });

  it('disables the applause ranking cache on the Cloudflare provider', async () => {
    const cache = createCloudflareRankingCache({
      environment: 'preview',
    });

    await expect(cache.getWeekly('2026-W28')).resolves.toBeUndefined();
    await expect(cache.getFull({
      day: '2026-07-10',
      week: '2026-W28',
      month: '2026-07',
      year: '2026',
    })).resolves.toBeUndefined();
    // The no-op leaf never reads snapshot payloads; any value must resolve.
    await expect(cache.setWeekly({} as never)).resolves.toBeUndefined();
    await expect(cache.setFull({} as never)).resolves.toBeUndefined();
  });
});
