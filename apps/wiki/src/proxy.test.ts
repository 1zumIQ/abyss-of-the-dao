import { afterEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { unstable_doesMiddlewareMatch } from 'next/experimental/testing/server';
import { negotiatedMarkdownPath } from '@/platform/publishing/negotiated-routes';
import { config, proxy } from './proxy';

const handleWikiProviderZoneRequest = vi.hoisted(() => vi.fn(() => new Response(null, {
  headers: { 'x-zone-result': 'forwarded' },
})));
vi.mock('#wiki/provider/zone-proxy', () => ({ handleWikiProviderZoneRequest }));

afterEach(() => vi.unstubAllEnvs());

describe('Wiki hidden locale routing', () => {
  it.each([
    ['/v54', { 'accept-language': 'zh-CN,en;q=0.9' }, '/zh/v54'],
    ['/does/not/exist', { cookie: 'daoyuan.locale=zh' }, '/zh/does/not/exist'],
    ['/v54?name=Lin&_rsc=payload', { cookie: 'daoyuan.locale=zh' }, '/zh/v54?name=Lin&_rsc=payload'],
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
    '/packages/dlc%3Adaoyuan.template_character',
    '/packages/dlc:daoyuan.template_character',
    '/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.sky_city/lore',
    '/packages/dlc%3Adaoyuan.template_character/lore/Places.Cities',
    `/characters/workshop/${workshopEntry}`,
    `/lore/workshop/${workshopEntry}`,
    `/embed/characters/workshop/${workshopEntry}`,
    `/modal/lore/workshop/${workshopEntry}`,
  ])('localizes the Workshop Dataset page %s although package IDs contain dots', async (path) => {
    expect(unstable_doesMiddlewareMatch({ config, nextConfig: {}, url: path })).toBe(true);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers: { 'accept-language': 'zh' } }));
    expect(response.headers.get('x-middleware-rewrite')).toBe(`https://wiki.example/zh${path}`);
  });

  it('negotiates Markdown for Workshop detail pages', async () => {
    vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
    const response = await proxy(new NextRequest(`https://wiki.example/lore/workshop/${workshopEntry}`, {
      headers: { accept: 'text/markdown' },
    }));
    expect(response.headers.get('x-middleware-rewrite'))
      .toBe(`https://wiki.example/md/negotiated/lore/workshop/${workshopEntry}`);
    expect(response.headers.get('vary')).toBe('Accept');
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
    ['/en/v54?name=Lin', 'zh', undefined, 'en'],
    ['/zh/legal/disclaimer?from=footer', 'en', 'daoyuan.locale=en', 'zh'],
  ])('persists an explicit locale URL %s before canonicalizing it', async (path, language, cookie, locale) => {
    const headers = new Headers({ 'Accept-Language': language });
    if (cookie) headers.set('Cookie', cookie);
    const response = await proxy(new NextRequest(`https://wiki.example${path}`, { headers }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe(`https://wiki.example${path.slice(3)}`);
    expect(response.headers.get('set-cookie')).toContain(`daoyuan.locale=${locale}`);
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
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

  it.each(['/workshop/mods', '/workshop-static/chunk.js', '/scripts/widget', '/scripts-static/chunk.js'])('preserves the owning zone for %s', async (path) => {
    const response = await proxy(new NextRequest(`https://wiki.example${path}`));
    expect(response.headers.get('x-zone-result')).toBe('forwarded');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('negotiates Markdown before selecting a UI locale and retains query parameters', async () => {
    vi.stubEnv('DAOYUAN_WIKI_PLATFORM_PROVIDER', 'cloudflare');
    const response = await proxy(new NextRequest('https://wiki.example/v54/characters/Lin?source=agent', {
      headers: { accept: 'text/markdown', cookie: 'daoyuan.locale=zh' },
    }));
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://wiki.example/md/negotiated/v54/characters/Lin?source=agent');
    expect(response.headers.get('vary')).toBe('Accept');
  });

  it('keeps Accept in the Vary set for a localized HTML representation', async () => {
    const response = await proxy(new NextRequest('https://wiki.example/v54/characters/Lin', {
      headers: { accept: 'text/html', 'accept-language': 'zh' },
    }));
    expect(response.headers.get('x-middleware-rewrite')).toBe('https://wiki.example/zh/v54/characters/Lin');
    expect(response.headers.get('vary')).toBe('Accept, Cookie, Accept-Language');
  });
});

describe('Wiki proxy Markdown negotiation policy', () => {
  it('rewrites the root Markdown representation to llms.txt', () => {
    expect(negotiatedMarkdownPath('/', true, true)).toBe('/llms.txt');
  });

  it('rewrites an accepted Markdown representation', () => {
    expect(negotiatedMarkdownPath(
      '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      true,
      true,
    )).toBe('/md/negotiated/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('keeps the public route when Markdown negotiation is not enabled or accepted', () => {
    expect(negotiatedMarkdownPath('/', true, false)).toBeUndefined();
    expect(negotiatedMarkdownPath(
      '/v53/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      false,
      true,
    )).toBeUndefined();
    expect(negotiatedMarkdownPath('/', false, true)).toBeUndefined();
  });
});
