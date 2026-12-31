import { readdirSync } from 'node:fs';
import { relative, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  getRewrittenUrl,
  isRewrite,
  unstable_doesMiddlewareMatch,
} from 'next/experimental/testing/server';
import { NextRequest } from 'next/server';
import { matchesMiddleware } from '../node_modules/vinext/dist/server/middleware-matcher.js';
import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_DATABASE_COLUMNS_PATH } from '@daoyuan/content/workshop-identity';
import { classifyWorkshopAccessRequest, createWorkshopAccessProxy, WORKSHOP_AUTH_SESSION_PATH, WORKSHOP_ACCESS_GATE_DENIED_PATH, WORKSHOP_ACCESS_GATE_PREPARING_PATH, WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH, WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH, WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH, WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH, WORKSHOP_HEALTHZ_PATH, WORKSHOP_OPERATOR_ROOT_PATH, WORKSHOP_READINESS_ROOT_PATH, WORKSHOP_REGISTRY_PACKAGE_LIST_PATH } from '@/platform/access/proxy';
import { REGISTRY_DISCOVERY_PATH_V1 } from '@daoyuan/domain/registry/authority';
import { createWorkshopAccessPolicy, type WorkshopAccessResult } from '@daoyuan/workshop-governance/access/server';

const { config: PROXY_CONFIG, createWorkshopLocaleProxy } = await vi.importActual<{
  config: { matcher: readonly string[] };
  createWorkshopLocaleProxy: typeof import('./proxy').createWorkshopLocaleProxy;
}>(pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href);

function workshopRequest(
  pathname: string,
  init: ConstructorParameters<typeof NextRequest>[1] = {},
  host = 'daoyuan.example',
): NextRequest {
  return new NextRequest(`https://${host}${pathname}`, init);
}

function accessProxy(result: WorkshopAccessResult) {
  const readAccess = vi.fn(async () => result);
  return {
    readAccess,
    proxy: createWorkshopAccessProxy({
      readAccess,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    }),
  };
}

function appEntryFiles(root: string): string[] {
  return readdirSync(root, { withFileTypes: true }).flatMap((entry) => {
    const pathname = resolve(root, entry.name);
    if (entry.isDirectory()) return appEntryFiles(pathname);
    return /\/(?:page|route)\.tsx?$/u.test(pathname) ? [pathname] : [];
  });
}

function entryPathname(appRoot: string, filename: string): string {
  const segments = relative(appRoot, filename)
    .replace(/\/(?:page|route)\.tsx?$/u, '')
    .split('/')
    .filter((segment) => !(segment.startsWith('(') && segment.endsWith(')')));
  return `/${segments.filter((segment) => segment !== '[locale]').map((segment) => decodeURIComponent(segment)).join('/')}`;
}

describe('Workshop hidden locale routing', () => {
  function localizedProxy(result: WorkshopAccessResult, enabled = 'true') {
    const readAccess = vi.fn(async (_request: Request) => result);
    return {
      readAccess,
      proxy: createWorkshopLocaleProxy(createWorkshopAccessProxy({
        readAccess,
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: enabled },
      })),
    };
  }

  it.each([
    ['/workshop', 'zh-CN, en;q=0.5', undefined, '/workshop/zh'],
    ['/workshop/configurations?tab=local', 'zh', 'daoyuan.locale=en', '/workshop/en/configurations?tab=local'],
    ['/workshop/packages/example/releases/1.0.0', 'fr', undefined, '/workshop/en/packages/example/releases/1.0.0'],
    ['/workshop/embed/opening-presets', 'zh', undefined, '/workshop/zh/embed/opening-presets'],
  ])('rewrites %s to the negotiated locale without an auth prerequisite', async (pathname, language, cookie, expected) => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const headers = new Headers({ 'Accept-Language': language });
    if (cookie) headers.set('Cookie', cookie);

    const response = await gate.proxy(workshopRequest(pathname, { headers }));

    expect(getRewrittenUrl(response)).toBe(`https://daoyuan.example${expected}`);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-middleware-override-headers')).toBeNull();
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each([
    [
      '/workshop/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example',
      'GET', {},
      '/workshop/en/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example',
    ],
    [
      '/workshop/packages/mod:pub_v1_0123456789abcdef0123456789abcdef.example',
      'HEAD', { Cookie: 'daoyuan.locale=zh' },
      '/workshop/zh/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example',
    ],
    [
      '/workshop/packages/mod%3apub_v1_0123456789abcdef0123456789abcdef.example',
      'GET', { Accept: 'text/x-component', RSC: '1' },
      '/workshop/en/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example',
    ],
    [
      '/workshop/packages/mod:pub_v1_0123456789abcdef0123456789abcdef.example/releases/%31.2.3',
      'GET', {},
      '/workshop/en/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example/releases/1.2.3',
    ],
    [
      '/workshop/publishers/%70ub_v1_0123456789abcdef0123456789abcdef',
      'GET', {},
      '/workshop/en/publishers/pub_v1_0123456789abcdef0123456789abcdef',
    ],
  ] as const)('rewrites public consumer route spelling %s to one canonical cache pathname', async (
    pathname,
    method,
    extraHeaders,
    expected,
  ) => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, {
      method,
      headers: { 'Accept-Language': 'en', ...extraHeaders },
    }));

    expect(getRewrittenUrl(response)).toBe(`https://daoyuan.example${expected}`);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('vary')).toBe('Cookie, Accept-Language');
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it('does not save an anonymous default without a language header', async () => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest('/workshop'));

    expect(getRewrittenUrl(response)).toBe('https://daoyuan.example/workshop/en');
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-middleware-set-cookie')).toBeNull();
    expect(response.headers.get('location')).toBeNull();
  });

  it.each([
    ['/workshop/zh', '/workshop/zh'],
    ['/workshop/zh/configurations?tab=local', '/workshop/zh/configurations?tab=local'],
    [
      '/workshop/zh/packages/mod:pub_v1_0123456789abcdef0123456789abcdef.example',
      '/workshop/zh/packages/mod%3Apub_v1_0123456789abcdef0123456789abcdef.example',
    ],
  ])('renders the explicit locale URL %s as is without saving a preference', async (pathname, expected) => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, {
      headers: { 'Accept-Language': 'en', Cookie: 'daoyuan.locale=en' },
    }));

    expect(getRewrittenUrl(response)).toBe(`https://daoyuan.example${expected}`);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('vary') ?? '').not.toMatch(/accept-language/iu);
  });

  it('renders an in-app Flight request at an explicit locale URL in the visitor\'s language', async () => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest('/workshop/zh/configurations', {
      headers: { Accept: 'text/x-component', RSC: '1', Cookie: 'daoyuan.locale=en' },
    }));

    expect(getRewrittenUrl(response)).toBe('https://daoyuan.example/workshop/en/configurations');
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('vary')).toContain('Cookie, Accept-Language');
  });

  it('keeps the public auth boundary and every credential before localizing a rejected page', async () => {
    const gate = localizedProxy({ kind: 'denied' });
    const headers = {
      Cookie: 'daoyuan.locale=zh; __Host-daoyuan-session=verified-session; other=value',
      Authorization: 'DPoP client-credential',
    };
    const response = await gate.proxy(workshopRequest('/workshop/create?untrusted=1', { headers }));
    const accessRequest = gate.readAccess.mock.calls[0]?.[0] as NextRequest | undefined;

    expect(accessRequest?.nextUrl.pathname).toBe('/workshop/create');
    expect(accessRequest?.headers.get('cookie')).toBe(headers.Cookie);
    expect(accessRequest?.headers.get('authorization')).toBe(headers.Authorization);
    const destination = new URL(getRewrittenUrl(response)!);
    expect(destination.pathname).toBe('/workshop/zh/access-gate/denied');
    expect(destination.searchParams.get('returnTo')).toBe('/workshop/create?untrusted=1');
    expect(response.status).toBe(403);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(response.headers.get('x-middleware-override-headers')).toBeNull();
  });

  it('localizes a rejected RSC page on a successful no-store transport', async () => {
    const gate = localizedProxy({ kind: 'denied' });
    const response = await gate.proxy(workshopRequest('/workshop/create?type=mod', {
      headers: {
        Accept: 'text/x-component',
        'Accept-Language': 'zh',
        RSC: '1',
      },
    }));
    const destination = new URL(getRewrittenUrl(response)!);

    expect(response.status).toBe(200);
    expect(destination.pathname).toBe('/workshop/zh/access-gate/denied');
    expect(destination.searchParams.get('returnTo')).toBe('/workshop/create?type=mod');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  });

  it.each([
    ['allowed', { kind: 'allowed', source: 'access-flag', session: null }, '/workshop/zh/create', 200],
    ['denied', { kind: 'denied' }, '/workshop/zh/access-gate/denied', 403],
  ] as const)('keeps the locale of an explicit URL after checking %s access with the public pathname', async (
    _kind,
    result,
    expected,
    status,
  ) => {
    const gate = localizedProxy(result);
    const response = await gate.proxy(workshopRequest('/workshop/zh/create?type=mod', {
      headers: { Cookie: 'daoyuan.locale=en; __Host-daoyuan-session=session' },
    }));
    const accessRequest = gate.readAccess.mock.calls[0]?.[0] as NextRequest | undefined;

    expect(accessRequest?.nextUrl.pathname).toBe('/workshop/create');
    expect(accessRequest?.headers.get('cookie')).toContain('__Host-daoyuan-session=session');
    expect(response.status).toBe(status);
    expect(response.headers.get('location')).toBeNull();
    expect(new URL(getRewrittenUrl(response)!).pathname).toBe(expected);
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
  });

  it('localizes an embed rejection while keeping the public return URL', async () => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest('/workshop/embed/private?theme=dark', {
      headers: { 'Accept-Language': 'zh' },
    }));
    const destination = new URL(getRewrittenUrl(response) ?? '');

    expect(destination.pathname).toBe('/workshop/zh/embed/access-gate/unauthenticated');
    expect(destination.searchParams.get('returnTo')).toBe('/workshop/embed/private?theme=dark');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('opens an admitted Draft editor document at its basic section before rendering', async () => {
    const gate = localizedProxy({ kind: 'allowed', source: 'access-flag', session: null });
    const response = await gate.proxy(workshopRequest('/workshop/drafts/draft%2Did?from=dashboard', {
      headers: { 'Accept-Language': 'zh' },
    }));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://daoyuan.example/workshop/drafts/draft-id/basic');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('opens a Draft editor through an explicit locale URL in that locale', async () => {
    const gate = localizedProxy({ kind: 'allowed', source: 'access-flag', session: null });
    const response = await gate.proxy(workshopRequest('/workshop/zh/drafts/draft-id'));

    expect(response.status).toBe(307);
    expect(response.headers.get('location')).toBe('https://daoyuan.example/workshop/zh/drafts/draft-id/basic');
    expect(response.headers.get('set-cookie')).toBeNull();
  });

  it.each([
    ['an RSC navigation', { kind: 'allowed', source: 'access-flag', session: null }, { Accept: 'text/x-component', RSC: '1' }, '/workshop/zh/drafts/draft-id'],
    ['a rejected document', { kind: 'unauthenticated' }, {}, '/workshop/zh/access-gate/preparing'],
  ] as const)('leaves %s of the Draft editor index to the page', async (_name, result, headers, expected) => {
    const gate = localizedProxy(result);
    const response = await gate.proxy(workshopRequest('/workshop/drafts/draft-id', {
      headers: { 'Accept-Language': 'zh', ...headers },
    }));

    expect(response.headers.get('location')).toBeNull();
    expect(new URL(getRewrittenUrl(response)!).pathname).toBe(expected);
  });

  it('keeps disabled internal URLs terminal before a canonical redirect', async () => {
    const gate = localizedProxy({ kind: 'allowed', source: 'development' }, 'false');
    const response = await gate.proxy(workshopRequest('/workshop/zh/create'));

    expect(response.status).toBe(404);
    expect(response.headers.get('location')).toBeNull();
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each(['/workshop/api/auth/session', '/workshop/authoring-guide.md', '/workshop/mvu-fields.md', '/workshop/sitemap.xml', '/workshop-static/registry/v1/current.json'])('keeps %s at its nonlocalized path', async (pathname) => {
    const gate = localizedProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, { headers: { 'Accept-Language': 'zh' } }));

    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });

  it('preserves terminal API rejections without rewriting to a locale page', async () => {
    const gate = localizedProxy({ kind: 'unavailable', reason: 'flags' });
    const response = await gate.proxy(workshopRequest('/workshop/api/authoring/dashboard/packages'));

    expect(response.status).toBe(503);
    expect(response.headers.get('retry-after')).toBe('60');
    expect(response.headers.get('x-middleware-rewrite')).toBeNull();
  });
});

describe('Workshop access Proxy coverage', () => {
  it.each([
    ['/workshop', true],
    ['/workshop/create', true],
    ['/workshop/authoring-guide.md', true],
    ['/workshop/mvu-fields.md', true],
    ['/workshop/sitemap.xml', true],
    ['/workshop/api/registry/packages', false],
    [WORKSHOP_HEALTHZ_PATH, true],
    [`${WORKSHOP_READINESS_ROOT_PATH}/registry`, true],
    [REGISTRY_DISCOVERY_PATH_V1, false],
    ['/workshop-static/chunks/app.js', false],
    ['/_next/static/chunks/app.js', false],
    ['/api/auth/discord', false],
    ['/workshop-adjacent', false],
  ])('matches %s only when expected', (url, expected) => {
    expect(unstable_doesMiddlewareMatch({
      config: PROXY_CONFIG,
      url: `https://daoyuan.example${url}`,
    })).toBe(expected);
  });

  it.each([
    ['/workshop', 'GET', 'user'],
    ['/workshop/authoring-guide.md', 'GET', 'public-reference-read'],
    ['/workshop/mvu-fields.md', 'GET', 'public-reference-read'],
    ['/workshop/sitemap.xml', 'GET', 'public-reference-read'],
    ['/workshop/embed/packages/example/releases/1.0.0/entries/example', 'GET', 'consumer-preview-document'],
    ['/workshop/api/admin/packages', 'POST', 'user'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'GET', 'registry-artifact-consumer'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'HEAD', 'registry-artifact-consumer'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'POST', 'user'],
    [REGISTRY_DISCOVERY_PATH_V1, 'GET', 'registry-public-read'],
    [REGISTRY_DISCOVERY_PATH_V1, 'HEAD', 'registry-public-read'],
    [REGISTRY_DISCOVERY_PATH_V1, 'POST', 'user'],
    [WORKSHOP_HEALTHZ_PATH, 'GET', 'monitoring-machine'],
    [WORKSHOP_DATABASE_COLUMNS_PATH, 'GET', 'monitoring-machine'],
    [`${WORKSHOP_HEALTHZ_PATH}/extra`, 'GET', 'user'],
    [`${WORKSHOP_READINESS_ROOT_PATH}/registry`, 'GET', 'monitoring-machine'],
    ['/workshop/api/internal/maintenance/consumer-cache', 'POST', 'maintenance-machine'],
    ['/workshop/api/internal/maintenance/assets', 'POST', 'user'],
    [WORKSHOP_OPERATOR_ROOT_PATH, 'GET', 'operator-machine'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}/whoami`, 'GET', 'operator-machine'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}/gates/access`, 'PUT', 'operator-machine'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}-adjacent`, 'GET', 'user'],
    [WORKSHOP_AUTH_SESSION_PATH, 'GET', 'session-read'],
    [WORKSHOP_AUTH_SESSION_PATH, 'POST', 'user'],
    ['/workshop/api/registry/dymod-keys', 'OPTIONS', 'registry-cors-preflight'],
    ['/workshop/api/registry/dymod-keys', 'GET', 'user'],
    [WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, 'GET', 'registry-public-read'],
    [WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, 'HEAD', 'registry-public-read'],
    [WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, 'POST', 'user'],
    [`${WORKSHOP_REGISTRY_PACKAGE_LIST_PATH}/example`, 'GET', 'registry-public-read'],
    [WORKSHOP_ACCESS_GATE_PREPARING_PATH, 'GET', 'gate-display'],
    [WORKSHOP_ACCESS_GATE_DENIED_PATH, 'GET', 'gate-display'],
    [WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH, 'GET', 'gate-display'],
    [WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH, 'GET', 'gate-display'],
    [WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH, 'GET', 'gate-display'],
    [WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH, 'GET', 'gate-display'],
    ['/workshop-static/chunks/app.js', 'GET', 'outside'],
  ] as const)('classifies %s %s as %s', (pathname, method, expected) => {
    expect(classifyWorkshopAccessRequest(pathname, method)).toBe(expected);
  });

  it('requires every App Router entry to remain explicitly classified', () => {
    const appRoot = resolve(process.cwd(), 'src/app');
    const entries = appEntryFiles(appRoot).map((filename) => ({
      filename,
      pathname: entryPathname(appRoot, filename),
    }));

    expect(entries.length).toBeGreaterThan(0);
    for (const entry of entries) {
      const routeClass = classifyWorkshopAccessRequest(entry.pathname, 'GET');
      expect(
        routeClass,
        `${relative(process.cwd(), entry.filename)} is outside the access map`,
      ).not.toBe('outside');
    }
  });

  it.each([
    [WORKSHOP_HEALTHZ_PATH, 'GET'],
    [WORKSHOP_DATABASE_COLUMNS_PATH, 'GET'],
    [`${WORKSHOP_READINESS_ROOT_PATH}/registry`, 'GET'],
    ['/workshop/api/internal/maintenance/consumer-cache', 'POST'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}/whoami`, 'GET'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}/whoami`, 'POST'],
    [WORKSHOP_AUTH_SESSION_PATH, 'GET'],
    ['/workshop/api/registry/dymod-keys', 'OPTIONS'],
    [WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, 'GET'],
    [WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, 'HEAD'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'GET'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'HEAD'],
    [REGISTRY_DISCOVERY_PATH_V1, 'GET'],
    [WORKSHOP_ACCESS_GATE_PREPARING_PATH, 'GET'],
    [WORKSHOP_ACCESS_GATE_DENIED_PATH, 'GET'],
    [WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH, 'GET'],
    [WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH, 'GET'],
    [WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH, 'GET'],
    [WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH, 'GET'],
  ])('bypasses only the isolated %s %s route', async (pathname, method) => {
    const gate = accessProxy({ kind: 'denied' });

    const response = await gate.proxy(workshopRequest(pathname, { method }));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull();
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each([
    ['/workshop', 'GET'],
    [REGISTRY_DISCOVERY_PATH_V1, 'GET'],
    [WORKSHOP_HEALTHZ_PATH, 'GET'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'GET'],
    ['/workshop/api/registry/packages/example/releases/1.0.0/artifact', 'HEAD'],
    ['/workshop/api/internal/maintenance/consumer-cache', 'POST'],
    [`${WORKSHOP_OPERATOR_ROOT_PATH}/whoami`, 'GET'],
  ])('fails closed before any access I/O for disabled %s', async (
    pathname,
    method,
  ) => {
    const readAccess = vi.fn(async (): Promise<WorkshopAccessResult> => ({
      kind: 'allowed',
      source: 'development',
    }));
    const proxy = createWorkshopAccessProxy({
      readAccess,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });

    const response = await proxy(workshopRequest(pathname, { method }));

    expect(response.status).toBe(404);
    expect(await response.text()).toBe('');
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-daoyuan-zone')).toBe('workshop');
    expect(readAccess).not.toHaveBeenCalled();
  });

  it.each([
    [{ kind: 'unauthenticated' }, WORKSHOP_ACCESS_GATE_PREPARING_PATH, 401, null],
    [{ kind: 'denied' }, WORKSHOP_ACCESS_GATE_DENIED_PATH, 403, null],
    [{ kind: 'unavailable', reason: 'flags' }, WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH, 503, '60'],
  ] as const)('rewrites a rejected page without redirecting its URL', async (
    result,
    destination,
    status,
    retryAfter,
  ) => {
    const gate = accessProxy(result);
    const response = await gate.proxy(workshopRequest(
      '/workshop/create?untrusted=1',
    ));

    expect(response.status).toBe(status);
    expect(response.headers.get('retry-after')).toBe(retryAfter);
    expect(isRewrite(response)).toBe(true);
    expect(new URL(getRewrittenUrl(response) ?? '').pathname).toBe(destination);
    expect(new URL(getRewrittenUrl(response) ?? '').searchParams.get('returnTo')).toBe('/workshop/create?untrusted=1');
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-daoyuan-zone')).toBe('workshop');
    expect(response.headers.get('x-robots-tag'))
      .toBe('noindex, nofollow, noarchive');
  });

  it.each([
    [{ kind: 'unauthenticated' }, WORKSHOP_ACCESS_GATE_PREPARING_PATH, null],
    [{ kind: 'denied' }, WORKSHOP_ACCESS_GATE_DENIED_PATH, null],
    [
      { kind: 'unavailable', reason: 'flags' },
      WORKSHOP_ACCESS_GATE_UNAVAILABLE_PATH,
      '60',
    ],
  ] as const)('keeps a rejected RSC page rewrite consumable by the current client', async (
    result,
    destination,
    retryAfter,
  ) => {
    const gate = accessProxy(result);
    const response = await gate.proxy(workshopRequest(
      '/workshop/create?untrusted=1',
      { headers: { Accept: 'text/x-component', RSC: '1' } },
    ));

    expect(response.status).toBe(200);
    expect(isRewrite(response)).toBe(true);
    expect(new URL(getRewrittenUrl(response) ?? '').pathname).toBe(destination);
    expect(response.headers.get('retry-after')).toBe(retryAfter);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  });

  it('uses the RSC media type that remains visible after Proxy strips Flight headers', async () => {
    const gate = accessProxy({ kind: 'denied' });
    const response = await gate.proxy(workshopRequest('/workshop/create', {
      headers: { Accept: 'text/x-component' },
    }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it.each([
    [{ kind: 'unauthenticated' }, WORKSHOP_EMBED_ACCESS_GATE_UNAUTHENTICATED_PATH, 401, null],
    [{ kind: 'denied' }, WORKSHOP_EMBED_ACCESS_GATE_DENIED_PATH, 403, null],
    [{ kind: 'unavailable', reason: 'flags' }, WORKSHOP_EMBED_ACCESS_GATE_UNAVAILABLE_PATH, 503, '60'],
  ] as const)('rewrites a rejected embed to a ready-capable gate', async (
    result,
    destination,
    status,
    retryAfter,
  ) => {
    const gate = accessProxy(result);
    const returnTo = '/workshop/embed/private?theme=dark';
    const response = await gate.proxy(workshopRequest(returnTo));
    const rewritten = new URL(getRewrittenUrl(response) ?? '');

    expect(response.status).toBe(status);
    expect(response.headers.get('retry-after')).toBe(retryAfter);
    expect(isRewrite(response)).toBe(true);
    expect(rewritten.pathname).toBe(destination);
    expect(rewritten.searchParams.get('returnTo')).toBe(returnTo);
    expect(response.headers.get('location')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('x-robots-tag'))
      .toBe('noindex, nofollow, noarchive');
  });

  it.each([
    [{ kind: 'unauthenticated' }, 401, null, 'AUTHENTICATION_REQUIRED'],
    [{ kind: 'denied' }, 403, null, 'WORKSHOP_ACCESS_DENIED'],
    [{ kind: 'unavailable', reason: 'flags' }, 503, '60', 'WORKSHOP_ACCESS_UNAVAILABLE'],
  ] as const)('returns a structured user API rejection', async (
    result,
    status,
    retryAfter,
    code,
  ) => {
    const gate = accessProxy(result);
    const response = await gate.proxy(workshopRequest(
      '/workshop/api/authoring/dashboard/packages',
    ));

    expect(response.status).toBe(status);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: { code, message: expect.any(String) } });
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-daoyuan-zone')).toBe('workshop');
    expect(response.headers.get('x-robots-tag'))
      .toBe('noindex, nofollow, noarchive');
    expect(response.headers.get('retry-after')).toBe(retryAfter);
  });

  it('adds visibility headers without forwarding authority or setting cache policy', async () => {
    const gate = accessProxy({
      kind: 'allowed',
      source: 'access-flag',
      session: null,
    });

    const response = await gate.proxy(workshopRequest('/workshop/api/admin'));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('cache-control')).toBeNull();
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull();
    expect(response.headers.get('x-daoyuan-zone')).toBe('workshop');
    expect(response.headers.get('x-robots-tag'))
      .toBe('noindex, nofollow, noarchive');
    expect([...response.headers.keys()].filter((name) => (
      /principal|access-granted|discord|subject/u.test(name)
    ))).toEqual([]);
  });

  const handlerCachedRoutes = [
    [`/workshop/api/drafts/draft-id/assets/asset-id/preview/${'a'.repeat(64)}`, 'GET'],
    ['/workshop/api/assets/private/01890d57-02d8-7cc1-98a1-123456789abe', 'GET'],
    ['/workshop/api/registry/dymod-keys', 'GET'],
    ['/workshop/api/registry/dymod-keys', 'HEAD'],
  ] as const;

  it.each(handlerCachedRoutes)('leaves %s %s cache policy to its handler after admission', async (path, method) => {
    const allowed = accessProxy({ kind: 'allowed', source: 'access-flag', session: null });
    const admitted = await allowed.proxy(workshopRequest(path, { method }));
    expect(allowed.readAccess).toHaveBeenCalledOnce();
    expect(admitted.headers.get('x-middleware-next')).toBe('1');
    expect(admitted.headers.get('cloudflare-cdn-cache-control')).toBeNull();
  });

  it.each(handlerCachedRoutes)('keeps a denied %s %s out of every cache', async (path, method) => {
    const denied = await accessProxy({ kind: 'denied' }).proxy(workshopRequest(path, { method }));
    expect(denied.status).toBe(403);
    expect(denied.headers.get('cache-control')).toBe('private, no-store');
    expect(denied.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
  });

  it('does not expose the verified targeting subject in a rejected response', async () => {
    const verifiedSubject = 'opaque-verified-subject';
    const policy = createWorkshopAccessPolicy({
      readSession: async () => ({
        principal: { provider: 'discord', subject: verifiedSubject },
        identitySnapshot: {
          username: 'fixture',
          displayName: 'Fixture',
          avatarHash: null,
        },
        issuedAt: 1_722_000_000,
      }),
      accessProvider: {
        evaluate: async () => false,
      },
    });
    const proxy = createWorkshopAccessProxy({
      readAccess: (request) => policy(request, {
        DAOYUAN_ENVIRONMENT: 'production',
      }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });

    const response = await proxy(workshopRequest(
      '/workshop/api/authoring/dashboard/packages',
    ));
    const responseSurface = JSON.stringify({
      headers: [...response.headers],
      body: await response.text(),
    });

    expect(response.status).toBe(403);
    expect(responseSurface).not.toContain(verifiedSubject);
  });

  it('leaves Development responses byte-for-byte outside the temporary gate', async () => {
    const gate = accessProxy({
      kind: 'allowed',
      source: 'development',
    });

    const response = await gate.proxy(workshopRequest('/workshop'));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull();
    expect(response.headers.get('x-robots-tag')).toBeNull();
  });

  it('applies the same gate to Wiki and direct Workshop hosts', async () => {
    const gate = accessProxy({ kind: 'denied' });

    const wiki = await gate.proxy(workshopRequest(
      '/workshop/api/registry/private',
      {},
      'daoyuan.example',
    ));
    const direct = await gate.proxy(workshopRequest(
      '/workshop/api/registry/private',
      {},
      'workshop.example',
    ));

    expect(wiki.status).toBe(403);
    expect(direct.status).toBe(403);
    expect(gate.readAccess).toHaveBeenCalledTimes(2);
  });

  it('does not treat client overrides or DPoP credentials as high-risk access', async () => {
    const readSession = vi.fn(async () => null);
    const evaluateFlag = vi.fn(async () => true);
    const policy = createWorkshopAccessPolicy({
      readSession,
      accessProvider: {
        evaluate: evaluateFlag,
      },
    });
    const proxy = createWorkshopAccessProxy({
      readAccess: (request) => policy(request, {
        DAOYUAN_ENVIRONMENT: 'production',
      }),
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });
    const response = await proxy(workshopRequest(
      '/workshop/api/drafts',
      {
        headers: {
          Authorization: 'DPoP client-credential',
          DPoP: 'client-proof',
          'X-Workshop-Identity': 'client-supplied',
          'X-Workshop-Access-Granted': 'true',
        },
      },
    ));

    expect(response.status).toBe(401);
    expect(readSession).toHaveBeenCalledOnce();
    expect(evaluateFlag).not.toHaveBeenCalled();
  });

  describe('operator Bearer token', () => {
    const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
    const environment = {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
      DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: '01890d57-02d8-7cc1-98a1-123456789abc',
    };
    function operatorProxy(zoneEnabled = 'true') {
      const readAccess = vi.fn(async (): Promise<WorkshopAccessResult> => ({ kind: 'unauthenticated' }));
      return {
        readAccess,
        proxy: createWorkshopAccessProxy({
          readAccess,
          environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: zoneEnabled },
        }),
      };
    }

    it.each([
      ['/workshop/api/drafts/draft-1/entries', 'PUT'],
      ['/workshop/api/review/submissions', 'GET'],
      ['/workshop/dashboard', 'GET'],
    ] as const)('admits %s %s for the verified token without reading user access', async (pathname, method) => {
      const gate = operatorProxy();
      const response = await gate.proxy(workshopRequest(pathname, {
        method,
        headers: { Authorization: `Bearer ${operatorToken}` },
      }));
      expect(response.headers.get('x-middleware-next')).toBe('1');
      expect(gate.readAccess).not.toHaveBeenCalled();
    });

    it('rejects a forged token of the same length through the user gate', async () => {
      const gate = operatorProxy();
      const forged = await gate.proxy(workshopRequest('/workshop/api/drafts', {
        headers: { Authorization: `Bearer ${'x'.repeat(operatorToken.length)}` },
      }));
      expect(forged.status).toBe(401);
      expect(gate.readAccess).toHaveBeenCalledOnce();
    });

    it('keeps the verified token closed when the zone is disabled', async () => {
      const gate = operatorProxy('false');
      const disabled = await gate.proxy(workshopRequest('/workshop/api/drafts', {
        headers: { Authorization: `Bearer ${operatorToken}` },
      }));
      expect(disabled.status).toBe(404);
      expect(gate.readAccess).not.toHaveBeenCalled();
    });
  });
});

describe('registered artifact consumer ingress', () => {
  const artifact = '/workshop/api/registry/packages/mod%3Apublisher.example/releases/1.2.3/artifact';

  function deployedProxy(environment: 'production' | 'preview') {
    const readAccess = vi.fn(async () => ({ kind: 'denied' as const }));
    const env = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', DAOYUAN_ENVIRONMENT: environment };
    return { env, readAccess, proxy: createWorkshopAccessProxy({ readAccess, environment: env }) };
  }
  const databasePaths = [artifact, '/workshop/api/readyz/authoring',
    '/workshop/api/readyz/downloads', '/workshop/api/readyz/registry', WORKSHOP_DATABASE_COLUMNS_PATH];

  it.each(databasePaths)('routes the PostgreSQL consumer %s through Proxy', (pathname) => {
    expect(unstable_doesMiddlewareMatch({ config: PROXY_CONFIG, url: `https://daoyuan.example${pathname}` })).toBe(true);
    expect(matchesMiddleware(pathname, [...PROXY_CONFIG.matcher])).toBe(true);
  });

  it('gates PostgreSQL consumers in Production through anonymous-capable access', async () => {
    const gate = deployedProxy('production');
    for (const pathname of databasePaths) {
      for (const method of ['GET', 'HEAD']) {
        const response = await gate.proxy(workshopRequest(pathname, { method }));
        expect(response.status).toBe(403);
        expect(response.headers.get('x-middleware-next')).toBeNull();
      }
    }
    expect(gate.readAccess).toHaveBeenCalledWith(expect.any(Request), gate.env, { allowAnonymous: true });
  });

  it('delegates PostgreSQL consumers to their handlers in Preview', async () => {
    const gate = deployedProxy('preview');
    for (const pathname of databasePaths) {
      for (const method of ['GET', 'HEAD']) {
        const response = await gate.proxy(workshopRequest(pathname, { method }));
        expect(response.status).toBe(200);
        expect(response.headers.get('x-middleware-next')).toBe('1');
      }
    }
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each(['production', 'preview'] as const)('keeps PostgreSQL-free reads ungated in %s', async (environment) => {
    const gate = deployedProxy(environment);
    for (const pathname of ['/workshop', '/workshop/packages/example', '/workshop/api/healthz',
      '/workshop/api/registry/packages', '/workshop/api/registry/downloads/counts']) {
      expect((await gate.proxy(workshopRequest(pathname))).headers.get('x-middleware-next')).toBe('1');
    }
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each(['GET', 'HEAD'])('preserves local and Preview %s delegation to the protected handler', async (method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(artifact, { method }));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('cache-control')).toBeNull();
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each(['POST', 'PUT', 'DELETE', 'PATCH', 'OPTIONS'])('keeps %s behind the user gate', async (method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(artifact, {
      method,
      headers: { Authorization: 'DPoP unverified', DPoP: 'unverified' },
    }));
    expect(response.status).toBe(401);
    expect(response.headers.get('x-middleware-next')).toBeNull();
  });
});

describe('public reference documents', () => {
  for (const pathname of ['/workshop/authoring-guide.md', '/workshop/mvu-fields.md', '/workshop/sitemap.xml']) {
    it.each(['GET', 'HEAD'])(`admits anonymous %s ${pathname} without Auth or flag I/O`, async (method) => {
      const proxy = createWorkshopAccessProxy({
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
        readAccess: async () => { throw new Error('Reference reads must not depend on authentication'); },
      });
      const response = await proxy(workshopRequest(`${pathname}?source=agent`, { method }));
      expect(response.headers.get('x-middleware-next')).toBe('1');
      expect(isRewrite(response)).toBe(false);
      expect(response.headers.get('set-cookie')).toBeNull();
    });

    it.each([undefined, 'false', 'TRUE'])(`keeps ${pathname} closed when zone enable is %s`, async (enabled) => {
      const proxy = createWorkshopAccessProxy({
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: enabled },
        readAccess: async () => { throw new Error('Disabled zone must not read access'); },
      });
      const response = await proxy(workshopRequest(pathname));
      expect(response.status).toBe(404);
      expect(response.headers.get('cache-control')).toBe('private, no-store');
    });
  }

  it.each([
    ['/workshop/authoring-guide.md', 'POST'],
    ['/workshop/mvu-fields.md', 'POST'],
    ['/workshop/sitemap.xml', 'POST'],
    ['/workshop/private.md', 'GET'],
    ['/workshop/mvu-fields.md/private', 'GET'],
    ['/workshop/authoring-guide.md.bak', 'GET'],
    ['/workshop/api/drafts/example/readme', 'GET'],
  ])('keeps %s %s protected', async (pathname, method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, { method }));
    expect(response.headers.get('x-middleware-next')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('public configuration document', () => {
  it.each(['GET', 'HEAD'])('admits anonymous %s without a cache veto', async (method) => {
    for (const pathname of ['/workshop/configurations', '/workshop/configurations/']) {
      const gate = accessProxy({ kind: 'unauthenticated' });
      const response = await gate.proxy(workshopRequest(pathname, { method }));
      expect(response.headers.get('x-middleware-next')).toBe('1');
      expect(response.headers.get('cache-control')).toBeNull();
      expect(response.headers.get('cloudflare-cdn-cache-control')).toBeNull();
      expect(response.headers.get('set-cookie')).toBeNull();
      expect(gate.readAccess).not.toHaveBeenCalled();
    }
  });

  it.each([
    ['/workshop/configurations/retired', 'GET'],
    ['/workshop/configurations-extra', 'GET'],
    ['/workshop/configurations', 'POST'],
    ['/workshop/api/configurations', 'GET'],
    ['/workshop/api/configurations', 'POST'],
    ['/workshop/api/registry/opening-directory/private', 'GET'],
  ])('keeps %s %s protected', async (pathname, method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, { method }));
    expect(response.headers.get('x-middleware-next')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('fails closed when the configuration zone is disabled', async () => {
    const proxy = createWorkshopAccessProxy({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      readAccess: async () => { throw new Error('Disabled zone must not read access'); },
    });
    const response = await proxy(workshopRequest('/workshop/configurations'));
    expect(response.status).toBe(404);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });
});

describe('public share landing', () => {
  it.each(['GET', 'HEAD'])('admits anonymous %s of a share link', async (method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest('/workshop/share/abc_123', { method }));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each([
    ['/workshop/share/abc_123', 'POST'],
    ['/workshop/share', 'GET'],
    ['/workshop/share/abc_123/edit', 'GET'],
    ['/workshop/shares/abc_123', 'GET'],
    ['/workshop/api/shares', 'POST'],
  ])('keeps %s %s protected', async (pathname, method) => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(pathname, { method }));
    expect(response.headers.get('x-middleware-next')).toBeNull();
    expect(response.headers.get('cache-control')).toBe('private, no-store');
  });

  it('answers 404 for a share link when the zone is disabled', async () => {
    const proxy = createWorkshopAccessProxy({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      readAccess: async () => { throw new Error('Disabled zone must not read access'); },
    });
    expect((await proxy(workshopRequest('/workshop/share/abc_123'))).status).toBe(404);
  });
});

describe('anonymous published Registry reads', () => {
  const packagePath = '/workshop/api/registry/packages/dlc%3Adaoyuan.winter';
  const releasePath = `${packagePath}/releases/1.2.0`;
  const publisherPath = `/workshop/api/registry/publishers/pub_v1_${'a'.repeat(32)}`;
  const publicPaths = [
    WORKSHOP_REGISTRY_PACKAGE_LIST_PATH, packagePath, `${packagePath}/releases`, releasePath,
    ...['readme', 'readme/raw', 'entries', 'assets', 'relations', 'browse'].map((part) => `${releasePath}/${part}`),
    publisherPath, `${publisherPath}/packages`, '/workshop/api/registry/targets',
    '/workshop/api/registry/downloads/rankings', '/workshop/api/registry/downloads/counts', `${packagePath}/downloads`,
    `${packagePath}/wiki`,
  ];
  it.each(publicPaths)('allows %s to reach its public handler without middleware cache veto', (pathname) => {
    for (const method of ['GET', 'HEAD']) {
      expect(classifyWorkshopAccessRequest(pathname, method)).toBe('registry-public-read');
    }
    expect(unstable_doesMiddlewareMatch({ config: PROXY_CONFIG, url: `https://daoyuan.example${pathname}` })).toBe(false);
    expect(matchesMiddleware(pathname, [...PROXY_CONFIG.matcher])).toBe(false);
  });
  it.each([
    `${releasePath}/browse/private`, `${releasePath}/artifact/private`, `${releasePath}/readme/raw/private`, `${packagePath}/downloads/private`,
    `${packagePath}/wiki/private`,
    `${publisherPath}/packages/private`, '/workshop/api/registry/targets/private',
    '/workshop/api/registry/opening-directory/private', '/workshop/api/registry/dymod-keys',
    '/workshop/api/registry', '/workshop/api/registry/downloads', '/workshop/api/registry/publishers',
    '/workshop/api/registry/private', '/workshop/api/drafts', '/workshop/api/admin/packages',
  ])('keeps unknown and protected %s under the access gate', (pathname) => {
    expect(classifyWorkshopAccessRequest(pathname, 'GET')).toBe('user');
    expect(unstable_doesMiddlewareMatch({ config: PROXY_CONFIG, url: `https://daoyuan.example${pathname}` })).toBe(true);
    expect(matchesMiddleware(pathname, [...PROXY_CONFIG.matcher])).toBe(true);
  });
});


describe('authenticated preview ingress', () => {
  const preview = '/workshop/api/registry/packages/dlc%3Adaoyuan.example/releases/1.0.0/entries/entry_01890d57-02d8-7cc1-98a1-123456789abc/preview';
  const consumerPaths = [preview, '/workshop/api/registry/opening-directory'];
  const embedDocuments = ['/workshop/embed/opening-presets', '/workshop/embed/packages/example/releases/1.0.0/entries/example'];

  it.each(consumerPaths.flatMap((path) => ['GET', 'HEAD'].map((method) => [path, method] as const)))(
    'delegates %s %s to consumer authorization',
    async (path, method) => {
      expect(classifyWorkshopAccessRequest(path, method)).toBe('registry-preview-consumer');
      expect(matchesMiddleware(path, [...PROXY_CONFIG.matcher])).toBe(false);
      const gate = accessProxy({ kind: 'unauthenticated' });
      expect((await gate.proxy(workshopRequest(path, { method }))).headers.get('x-middleware-next')).toBe('1');
      expect(gate.readAccess).not.toHaveBeenCalled();
    },
  );

  it.each(consumerPaths.flatMap((path) => ['POST', 'PATCH', 'DELETE', 'OPTIONS'].map((method) => [path, method] as const)))(
    'keeps %s %s behind the user gate',
    async (path, method) => {
      const gate = accessProxy({ kind: 'unauthenticated' });
      expect((await gate.proxy(workshopRequest(path, { method }))).status).toBe(401);
    },
  );

  it.each(consumerPaths)('classifies paths below %s as user routes', (path) => {
    expect(classifyWorkshopAccessRequest(`${path}/private`, 'GET')).toBe('user');
  });

  it.each(embedDocuments)('admits anonymous requests for the embed document at %s', async path => {
    const gate = accessProxy({ kind: 'unauthenticated' });
    const response = await gate.proxy(workshopRequest(path));
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expect(response.headers.get('cache-control')).toBeNull();
    expect(response.headers.get('set-cookie')).toBeNull();
    expect(gate.readAccess).not.toHaveBeenCalled();
  });

  it.each(embedDocuments)('keeps the embed document at %s closed when the zone is disabled', async path => {
    const readAccess = vi.fn(async (): Promise<WorkshopAccessResult> => ({ kind: 'unauthenticated' }));
    const disabled = createWorkshopAccessProxy({ readAccess, environment: {} });
    expect((await disabled(workshopRequest(path))).status).toBe(404);
    expect(readAccess).not.toHaveBeenCalled();
  });
});
