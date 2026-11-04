import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const inspectHeaders = [
  "import config from './next.config.mjs';",
  'process.stdout.write(JSON.stringify(await config.headers()));',
].join(' ');

type HeaderRule = {
  source: string;
  headers: Array<{ key: string; value: string }>;
};

const METADATA_DISCOVERY_PATHS = ['/robots.txt', '/sitemap.xml'] as const;
const BROWSER_CACHE_CONTROL = 'public, max-age=0, must-revalidate';
const CDN_CACHE_CONTROL = 'public, s-maxage=3600';

function headersFor(provider: 'cloudflare' | 'vercel'): HeaderRule[] {
  const result = spawnSync(process.execPath, ['--input-type=module', '--eval', inspectHeaders], {
    cwd: root,
    encoding: 'utf8',
    env: {
      ...process.env,
      DAOYUAN_ENABLE_AGENT_FRIENDLY: 'false',
      DAOYUAN_WIKI_PLATFORM_PROVIDER: provider,
      ...(provider === 'vercel'
        ? { NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://assets.example' }
        : {}),
    },
  });

  expect(result.stderr).toBe('');
  expect(result.status).toBe(0);
  return JSON.parse(result.stdout) as HeaderRule[];
}

function publicDiscoveryPolicyRulesFor(provider: 'cloudflare' | 'vercel') {
  return headersFor(provider)
    .filter(({ headers }) => headers.some(({ key, value }) =>
      value === BROWSER_CACHE_CONTROL
      || key === 'Cloudflare-CDN-Cache-Control'
      || key === 'Vercel-CDN-Cache-Control'))
    .map(({ source, headers }) => ({
      source,
      headers: Object.fromEntries(headers.map(({ key, value }) => [key, value])),
    }))
    .sort((left, right) => left.source.localeCompare(right.source));
}

describe('public discovery document build cache policy', () => {
  it.each([
    ['cloudflare', 'Cloudflare-CDN-Cache-Control'],
    ['vercel', 'Vercel-CDN-Cache-Control'],
  ] as const)('uses the %s CDN override on exactly the discovery paths', (provider, cdnHeader) => {
    expect(publicDiscoveryPolicyRulesFor(provider)).toEqual(METADATA_DISCOVERY_PATHS.map((source) => ({
      source,
      headers: {
        'Cache-Control': BROWSER_CACHE_CONTROL,
        [cdnHeader]: CDN_CACHE_CONTROL,
      },
    })));
  });
});
