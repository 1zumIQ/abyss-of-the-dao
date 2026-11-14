// @vitest-environment node

import { ZONE_PATHS } from '@daoyuan/content/zones';
import { NextRequest } from 'next/server';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';

const { config: proxyConfig, proxy } = await vi.importActual<{
  config: { matcher: readonly string[] };
  proxy(request: NextRequest): Response;
}>(pathToFileURL(resolve(process.cwd(), 'src/proxy.ts')).href);

const EXPECTED_HEADERS = {
  'Access-Control-Allow-Methods': 'GET, HEAD, OPTIONS',
  'Access-Control-Allow-Origin': '*',
  'Cache-Control': 'no-store',
  'X-Content-Type-Options': 'nosniff',
  'X-Daoyuan-Zone': 'scripts',
  'X-Robots-Tag': 'noindex, nofollow, noarchive',
} as const;

function request(method = 'GET'): NextRequest {
  return new NextRequest('https://daoyuan.example/scripts/fixture.html', {
    method,
  });
}

function expectZoneHeaders(headers: Headers): void {
  for (const [key, value] of Object.entries(EXPECTED_HEADERS)) {
    expect(headers.get(key)).toBe(value);
  }
}

afterEach(() => vi.unstubAllEnvs());

describe('Scripts zone delivery policy', () => {
  it('applies the private read-only headers to every configured path', async () => {
    const configModule = await import(
      pathToFileURL(resolve(process.cwd(), 'next.config.mjs')).href
    ) as {
      default: {
        headers(): Promise<readonly {
          source: string;
          headers: readonly { key: string; value: string }[];
        }[]>;
      };
    };

    const rules = await configModule.default.headers();

    expect(rules).toHaveLength(1);
    expect(rules[0]?.source).toBe('/:path*');
    expect(Object.fromEntries(
      rules[0]?.headers.map(({ key, value }) => [key, value]) ?? [],
    )).toEqual(EXPECTED_HEADERS);
  });

  it('builds its pages under the base path and its assets under the asset prefix', async () => {
    // Next reads the asset prefix and the Proxy matcher as literals; they
    // are the zone URL space's.
    const { basePath, assetPrefix } = ZONE_PATHS.scripts;
    const { default: config } = await import(
      pathToFileURL(resolve(process.cwd(), 'next.config.mjs')).href
    ) as { default: { assetPrefix: string } };

    expect(config.assetPrefix).toBe(assetPrefix);
    expect(proxyConfig.matcher).toEqual([`${basePath}/:path*`]);
    expect(existsSync(resolve(process.cwd(), `src/app${basePath}/page.tsx`))).toBe(true);
  });

  it('fails closed before serving a disabled zone', () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'TRUE');

    const response = proxy(request());

    expect(response.status).toBe(404);
    expectZoneHeaders(response.headers);
  });

  it('serves preflight and rejects write methods with an explicit Allow policy', () => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');

    const preflight = proxy(request('OPTIONS'));
    const write = proxy(request('POST'));

    expect(preflight.status).toBe(204);
    expect(preflight.headers.get('Allow')).toBe('GET, HEAD, OPTIONS');
    expectZoneHeaders(preflight.headers);
    expect(write.status).toBe(405);
    expect(write.headers.get('Allow')).toBe('GET, HEAD, OPTIONS');
    expectZoneHeaders(write.headers);
  });

  it.each(['GET', 'HEAD'])('forwards enabled %s requests with zone headers', (method) => {
    vi.stubEnv('DAOYUAN_SCRIPTS_ZONE_ENABLED', 'true');

    const response = proxy(request(method));

    expect(response.status).toBe(200);
    expect(response.headers.get('x-middleware-next')).toBe('1');
    expectZoneHeaders(response.headers);
  });
});
