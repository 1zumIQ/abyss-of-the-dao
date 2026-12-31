import { describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import { config, proxy } from './proxy';

const handleWikiProviderZoneRequest = vi.hoisted(() => vi.fn(() => new Response(null, {
  headers: { 'x-zone-result': 'forwarded' },
})));
vi.mock('#wiki/provider/zone-proxy', () => ({ handleWikiProviderZoneRequest }));

describe('Wiki hidden locale routing', () => {
  it.each([
    ['/does/not/exist', { cookie: 'daoyuan.locale=zh' }, '/zh/does/not/exist'],
    ['/v54?name=Lin&_rsc=payload', { cookie: 'daoyuan.locale=zh', RSC: '1' }, '/zh/v54?name=Lin&_rsc=payload'],
    ['/legal/disclaimer', { cookie: 'daoyuan.locale=en', 'accept-language': 'zh' }, '/en/legal/disclaimer'],
    ['/embed/v54/characters/Lin', {}, '/en/embed/v54/characters/Lin'],
    ['/modal/v54/characters/Lin', { 'accept-language': 'zh' }, '/zh/modal/v54/characters/Lin'],
    ['/latest', { 'accept-language': 'zh' }, '/zh/latest'],
    ['/latest/characters/Lin', {}, '/en/latest/characters/Lin'],
    ['/latest/lore', {}, '/en/latest/lore'],
    ['/latest/fortunes', {}, '/en/latest/fortunes'],
  ] as const)('rewrites %s to its selected static locale', async (path, headers, expected) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(true);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers }));
    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example${expected}`);
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(response.headers.get('location')).toBeNull();
  });

  const workshopEntry = '0198c0de-0000-7000-8000-000000000001';
  it.each([
    '/vws/characters',
    '/vws/lore',
    // A preselected package ID contains a dot, in the query only.
    '/vws/characters?package=dlc%3Adaoyuan.template_character',
    `/vws/characters/${workshopEntry}`,
    `/vws/lore/${workshopEntry}`,
    `/embed/vws/characters/${workshopEntry}`,
    `/modal/vws/lore/${workshopEntry}`,
  ])('localizes the Workshop page %s', async (path) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(true);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers: { 'accept-language': 'zh' } }));
    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example/zh${path}`);
  });

  it('preserves authentication and preference cookies without overriding the request', async () => {
    const cookie = 'daoyuan.locale=zh; __Host-daoyuan-session=signed; default-version=v49';
    const request = new NextRequest('https://wiki.example/v54', { headers: { cookie } });
    const response = await proxy(request);
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://wiki.example/zh/v54');
    expect(response.headers.get('x-middleware-override-headers')).toBeNull();
    expect(request.headers.get('cookie')).toBe(cookie);
  });

  it.each([
    ['/en/v55?_rsc=probe', { cookie: 'daoyuan.locale=zh' }, '/zh/v55?_rsc=probe'],
    ['/zh/v55', { accept: 'text/x-component', cookie: 'daoyuan.locale=en' }, '/en/v55'],
    ['/zh', { accept: 'text/x-component', 'accept-language': 'en' }, '/en'],
  ] as const)('renders the in-app Flight request %s in the visitor\'s language', async (path, headers, expected) => {
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers }));

    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example${expected}`);
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each([
    ['/en/changelog?from=footer', 'zh', undefined],
    ['/zh/legal/disclaimer?from=footer', 'en', 'daoyuan.locale=en'],
  ])('renders the explicit locale URL %s as is, whatever the visitor prefers', async (path, language, cookie) => {
    const headers = new Headers({ 'Accept-Language': language });
    if (cookie) headers.set('Cookie', cookie);
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(true);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers }));

    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example${path}`);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('vary')).toBeNull();
  });

  it.each([
    '/api', '/api/auth/session', '/api/v1/catalog/agent/search', '/md', '/md/v54/characters/Lin',
    '/_next/static/chunk.js', '/_next/image?url=portrait.webp', '/favicon.ico',
    '/llms.txt', '/sitemap.xml', '/sitemap.md', '/robots.txt', '/applause-character-registry.json',
    '/_daoyuan/catalog-search/index.json', '/rank-logos/runtime/rank.webp', '/_headers',
  ])('does not localize machine or static asset requests: %s', async (path) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(false);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`));
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  // The matcher must stay a literal for Next's static analysis, so it is
  // checked against every prefix the zone URL space gives another zone.
  const zonePaths = Object.values(ZONE_PATHS)
    .flatMap(({ basePath, assetPrefix }) => [basePath, assetPrefix])
    .flatMap((prefix) => [prefix, `${prefix}/mods`, `${prefix}/chunk.js`]);
  it.each(zonePaths)('preserves the owning zone for %s', async (path) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(true);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`));
    expect(response.headers.get('x-zone-result')).toBe('forwarded');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  // The Worker answers these addresses with Markdown too, in either language spelling.
  it.each([
    ['/v54', '/zh/v54', 'Cookie, Accept-Language, Accept'],
    ['/v54/characters/Lin', '/zh/v54/characters/Lin', 'Cookie, Accept-Language, Accept'],
    ['/vws', '/zh/vws', 'Cookie, Accept-Language, Accept'],
    [`/vws/lore/${workshopEntry}`, `/zh/vws/lore/${workshopEntry}`, 'Cookie, Accept-Language, Accept'],
    ['/en/v54/lore', '/en/v54/lore', 'Accept'],
    ['/zh/v54/characters/Lin', '/zh/v54/characters/Lin', 'Accept'],
  ])('varies the HTML of %s by Accept beside its language', async (path, expected, vary) => {
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, {
      headers: { accept: 'text/html', 'accept-language': 'zh' },
    }));
    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example${expected}`);
    expect(response.headers.get('vary')).toBe(vary);
  });
});
