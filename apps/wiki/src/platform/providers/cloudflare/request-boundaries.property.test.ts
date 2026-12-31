import fc from 'fast-check';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';
import { SUPPORTED_LOCALES } from '@daoyuan/i18n/core';

import { APPLAUSE_API_PATHS } from '@daoyuan/applause/protocol';
import { SHARE_OG_IMAGE_PATH } from '@daoyuan/sharing/domain';

import { checkApplauseIngress } from './applause-ingress';
import { checkShareIngress } from './share-ingress';
import { rejectDirectModalRouteRequest } from './modal-route-boundary';
import { rejectMissingStaticAssetRequest } from './static-asset-boundary';
import { handleWikiProviderZoneRequest } from './zone-proxy';

const ORIGIN = 'https://wiki.example';
const INTERNAL_PREFIXES = ['/_next/static', '/_daoyuan'] as const;

/** Percent-encodes some unreserved ASCII characters, in either hex case, as a client may. */
function encodeSomeUnreserved(path: string, picks: readonly boolean[], upper: boolean): string {
  return [...path].map((char, index) => {
    if (!/[A-Za-z0-9\-._~]/u.test(char) || !picks[index % Math.max(picks.length, 1)]) return char;
    const hex = char.charCodeAt(0).toString(16);
    return `%${upper ? hex.toUpperCase() : hex}`;
  }).join('');
}

const segment = fc.oneof(
  fc.constantFrom('_next', 'static', '_daoyuan', '_daoyuanx', 'chunks', 'modal', 'a.js', '.', '..', ''),
  fc.stringMatching(/^[A-Za-z0-9_~.-]{1,6}$/u),
);
const plainPath = fc.array(segment, { maxLength: 4 }).map((segments) => `/${segments.join('/')}`);

describe('Wiki Worker request boundaries', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
  });

  it('answers 404 exactly for paths in the internal asset namespaces, however their unreserved bytes are encoded', () => {
    fc.assert(
      fc.property(
        fc.oneof(plainPath, fc.constantFrom(...INTERNAL_PREFIXES).chain((prefix) => plainPath.map((rest) => `${prefix}${rest}`))),
        fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
        fc.boolean(),
        (path, picks, upper) => {
          // The path a browser resolves the plain spelling to is the namespace oracle.
          const resolved = new URL(path, ORIGIN).pathname;
          const internal = INTERNAL_PREFIXES.some((prefix) => resolved === prefix || resolved.startsWith(`${prefix}/`));
          const encoded = encodeSomeUnreserved(resolved, picks, upper);
          const response = rejectMissingStaticAssetRequest(new Request(`${ORIGIN}${encoded}`));
          expect(response?.status ?? null).toBe(internal ? 404 : null);
        },
      ),
      { numRuns: 300, seed: 20261230 },
    );
  });

  it.each(['', ...SUPPORTED_LOCALES.map((locale) => `/${locale}`)])('for every modal path and transport under "%s", lets only RSC requests through the current Modal namespace', (prefix) => {
    const versions = [REGISTERED_VERSION_KEYS[0]!, 'not-a-version'];
    const shapes = [
      '/modal',
      '/modal/',
      `/modal/${versions[0]}/characters/a`,
      `/modal/${versions[0]}/characters/a.rsc`,
      '/modalx/a',
      `/${versions[0]}/modal/characters/a`,
      `/${versions[1]}/modal/characters/a`,
      `/${versions[0]}/characters/a`,
      '/',
    ];
    for (const path of shapes) {
      for (const rscHeader of [false, true]) {
        const request = new Request(`${ORIGIN}${prefix}${path}`, { headers: rscHeader ? { RSC: '1' } : {} });
        const current = path === '/modal' || path.startsWith('/modal/');
        const legacy = path.split('/')[2] === 'modal' && path.split('/')[1] === versions[0];
        const rsc = rscHeader || path.endsWith('.rsc');
        const rejected = legacy || (current && !rsc);
        expect(rejectDirectModalRouteRequest(request)?.status ?? null, `${path} rsc=${rscHeader}`).toBe(rejected ? 404 : null);
      }
    }
  });

  it('still refuses a document request whose encoded suffix only looks like the modal transport', () => {
    const request = new Request(`${ORIGIN}/modal/${REGISTERED_VERSION_KEYS[0]}/characters/a%2Ersc`);
    expect(rejectDirectModalRouteRequest(request)?.status).toBe(404);
  });

  // Every spelling the framework, or anything before it, could resolve to the guarded path.
  const spelled = (path: string) => fc.record({
    picks: fc.array(fc.boolean(), { minLength: 1, maxLength: 8 }),
    upper: fc.boolean(),
    slash: fc.constantFrom('/', '//', '/%2F', '%2F'),
    trailing: fc.constantFrom('', '/', '//', '%2F'),
  }).map(({ picks, upper, slash, trailing }) => (
    `/${path.slice(1).split('/').map((part) => encodeSomeUnreserved(part, picks, upper)).join(slash)}${trailing}`
  ));

  it('meters an anonymous endpoint and closes the modal namespace however the path is spelled', async () => {
    const limited = { limit: vi.fn(async () => ({ success: false })) };
    const guarded = [
      { method: 'POST', path: APPLAUSE_API_PATHS.write, check: (request: Request) => checkApplauseIngress(request, { APPLAUSE_WRITE_RATE_LIMITER: limited }), status: 429 },
      ...Object.entries(APPLAUSE_API_PATHS).filter(([name]) => name !== 'write').map(([, path]) => (
        { method: 'GET', path, check: (request: Request) => checkApplauseIngress(request, { APPLAUSE_READ_RATE_LIMITER: limited }), status: 429 }
      )),
      { method: 'GET', path: SHARE_OG_IMAGE_PATH, check: (request: Request) => checkShareIngress(request, { SHARE_IMAGE_RATE_LIMITER: limited }), status: 429 },
      { method: 'GET', path: `/modal/${REGISTERED_VERSION_KEYS[0]}/characters/a`, check: async (request: Request) => rejectDirectModalRouteRequest(request), status: 404 },
      { method: 'GET', path: `/${REGISTERED_VERSION_KEYS[0]}/modal/characters/a`, check: async (request: Request) => rejectDirectModalRouteRequest(request), status: 404 },
    ];
    await fc.assert(
      fc.asyncProperty(
        fc.constantFrom(...guarded).chain((guard) => spelled(guard.path).map((path) => ({ ...guard, path }))),
        async ({ method, path, check, status }) => {
          expect((await check(new Request(`${ORIGIN}${path}`, { method })))?.status, `${method} ${path}`).toBe(status);
        },
      ),
      { numRuns: 300, seed: 20261234 },
    );
  });

  it('leaves neighbouring paths and other methods unmetered', async () => {
    const limiter = { limit: vi.fn(async () => ({ success: false })) };
    const bindings = { APPLAUSE_WRITE_RATE_LIMITER: limiter, APPLAUSE_READ_RATE_LIMITER: limiter, SHARE_IMAGE_RATE_LIMITER: limiter };
    for (const [method, path] of [['PUT', APPLAUSE_API_PATHS.write], ['POST', `${APPLAUSE_API_PATHS.write}x`], ['POST', SHARE_OG_IMAGE_PATH], ['GET', `${SHARE_OG_IMAGE_PATH}/x`], ['GET', '/%ff']] as const) {
      const request = new Request(`${ORIGIN}${path}`, { method });
      expect(await checkApplauseIngress(request, bindings)).toBeUndefined();
      expect(await checkShareIngress(request, bindings)).toBeUndefined();
    }
    expect(limiter.limit).not.toHaveBeenCalled();
  });

  it('proxies Scripts paths only to a loopback HTTP origin, and only for reads', async () => {
    const origins = fc.constantFrom(
      'http://127.0.0.1:3002',
      'http://localhost:3002',
      'http://LOCALHOST:3002',
      'https://localhost:3002',
      'http://127.0.0.1.example:3002',
      'http://localhost.example',
      'http://user@localhost:3002',
      'http://localhost:3002/base',
      'http://localhost:3002?x=1',
      'http://[::1]:3002',
      'http://scripts.example',
      ' http://127.0.0.1:3002 ',
      'not a url',
      '',
    );
    await fc.assert(
      fc.asyncProperty(
        origins,
        fc.constantFrom('true', 'false', ''),
        fc.constantFrom('GET', 'HEAD', 'POST', 'PUT'),
        fc.constantFrom('/scripts/widget.js', '/scripts-static/a.js', '/scripts', '/scriptsx', '/lore'),
        async (origin, enabled, method, path) => {
          vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', enabled);
          vi.stubEnv('SCRIPTS_ZONE_ORIGIN', origin);
          const fetchMock = vi.fn(async (_input: Request) => new Response('ok'));
          vi.stubGlobal('fetch', fetchMock);

          const response = await handleWikiProviderZoneRequest(new NextRequest(`${ORIGIN}${path}`, { method }));

          const forwarded = fetchMock.mock.calls[0]?.[0];
          if (forwarded === undefined) {
            if (response.status !== 200) expect(response.status).toBe(404);
            return;
          }
          const target = new URL(forwarded.url);
          expect(enabled).toBe('true');
          expect(['GET', 'HEAD']).toContain(method);
          expect(target.protocol).toBe('http:');
          expect(['127.0.0.1', 'localhost']).toContain(target.hostname);
          expect(target.username).toBe('');
          expect(`${target.pathname}`).toBe(path);
        },
      ),
      { numRuns: 200, seed: 20261231 },
    );
  });
});
