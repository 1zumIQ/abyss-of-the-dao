import fc from 'fast-check';
import { NextRequest } from 'next/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { REGISTERED_VERSION_KEYS } from '@daoyuan/content/versioning';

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

  it('for every modal path shape and transport, lets only RSC requests through the current Modal namespace', () => {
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
        const request = new Request(`${ORIGIN}${path}`, { headers: rscHeader ? { RSC: '1' } : {} });
        const current = path === '/modal' || path.startsWith('/modal/');
        const legacy = path.split('/')[2] === 'modal' && path.split('/')[1] === versions[0];
        const rsc = rscHeader || path.endsWith('.rsc');
        const rejected = legacy || (current && !rsc);
        expect(rejectDirectModalRouteRequest(request)?.status ?? null, `${path} rsc=${rscHeader}`).toBe(rejected ? 404 : null);
      }
    }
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
