import { existsSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

import { ZONE_PATHS, zoneOfPathname } from '@daoyuan/content/zones';
import { parse as parseJsonc } from 'jsonc-parser';
import { afterEach, describe, expect, it, vi } from 'vitest';

// Cloudflare, Next and the static asset headers read these paths as
// literals; each must be the Workshop zone's path from the zone URL space.
const { basePath, assetPrefix } = ZONE_PATHS.workshop;
const appRoot = fileURLToPath(new URL('../..', import.meta.url));

afterEach(() => vi.unstubAllEnvs());

describe('Workshop zone paths', () => {
  it('routes exactly the zone prefixes to the Worker on each environment host', () => {
    const wrangler = parseJsonc(readFileSync(`${appRoot}/wrangler.jsonc`, 'utf8')) as {
      env: Record<string, { routes: { pattern: string; zone_name: string }[] }>;
    };
    for (const { routes } of Object.values(wrangler.env)) {
      const hosts = [...new Set(routes.map(({ pattern }) => pattern.slice(0, pattern.indexOf('/'))))];
      expect(hosts).toHaveLength(1);
      expect(routes.map(({ pattern }) => pattern)).toEqual([`${hosts[0]}${basePath}*`, `${hosts[0]}${assetPrefix}*`]);
    }
  });

  it('builds its pages under the base path and its assets under the asset prefix', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_PLATFORM_PROVIDER', 'cloudflare');
    vi.stubEnv('DAOYUAN_WORKSHOP_DYMOD_TRUSTED_PUBLIC_KEY_REGISTRY', '');
    vi.stubEnv('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', '');
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    const { default: config } = await import(new URL('../../next.config.mjs', import.meta.url).href) as {
      default: { assetPrefix: string; images: { path: string } };
    };

    expect(config.assetPrefix).toBe(assetPrefix);
    expect(config.images.path).toBe(`${assetPrefix}/_next/image`);
    expect(existsSync(`${appRoot}/src/app${basePath}`)).toBe(true);
    expect(existsSync(`${appRoot}/src/app${assetPrefix}`)).toBe(true);
  });

  it('sets static headers only for paths in the zone', () => {
    const rules = readFileSync(`${appRoot}/public/_headers`, 'utf8')
      .split('\n')
      .filter((line) => line.startsWith('/') && line !== '/*');
    expect(rules).toContain(`${assetPrefix}/_next/static/*`);
    for (const rule of rules) expect(zoneOfPathname(rule.replace(/\/?\*$/u, ''))).toBe('workshop');
  });
});
