import { spawnSync } from 'node:child_process';
import { resolve } from 'node:path';
import { ZONE_PATHS } from '@daoyuan/content/zones';
import { describe, expect, it } from 'vitest';

const root = resolve(import.meta.dirname, '../../..');
const inspectRewrites = [
  "import config from './next.config.mjs';",
  'process.stdout.write(JSON.stringify(await config.rewrites()));',
].join(' ');

type RewritesShape = {
  beforeFiles: Array<{ source: string; destination: string }>;
};

function runWithProvider(
  provider: 'cloudflare' | 'vercel',
  overrides: Readonly<Record<string, string>> = {},
) {
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    DAOYUAN_WIKI_PLATFORM_PROVIDER: provider,
    // Keep the negotiation rewrites out of the inspected config (unset
    // enables them by default), and drop zone env a developer may have
    // exported so only the per-case overrides decide.
    DAOYUAN_ENABLE_AGENT_FRIENDLY: 'false',
    DAOYUAN_WORKSHOP_ZONE_ENABLED: undefined,
    DAOYUAN_SCRIPTS_ZONE_ENABLED: undefined,
    WORKSHOP_ZONE_ORIGIN: undefined,
    SCRIPTS_ZONE_ORIGIN: undefined,
    ...overrides,
  };

  return spawnSync(process.execPath, ['--input-type=module', '--eval', inspectRewrites], {
    cwd: root,
    encoding: 'utf8',
    env,
  });
}

// next.config.mjs imports no TypeScript, so its rewrite sources stay
// literal; these expectations take them from the zone URL space.
const { basePath, assetPrefix } = ZONE_PATHS.workshop;
const workshopRewritesFor = (origin: string) => [
  { source: basePath, destination: `${origin}${basePath}` },
  { source: `${basePath}/:path+`, destination: `${origin}${basePath}/:path+` },
  { source: `${assetPrefix}/:path+`, destination: `${origin}${assetPrefix}/:path+` },
];

describe('Cloudflare Workshop zone rewrites', () => {
  it('registers Workshop rewrites only for loopback origins in development', () => {
    const result = runWithProvider('cloudflare', {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      WORKSHOP_ZONE_ORIGIN: 'http://127.0.0.1:3001',
    });

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as RewritesShape;
    expect(rewrites.beforeFiles).toEqual(workshopRewritesFor('http://127.0.0.1:3001'));
  });

  it('keeps Workshop rewrites unregistered for non-loopback origins', () => {
    const result = runWithProvider('cloudflare', {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      WORKSHOP_ZONE_ORIGIN: 'https://daoyuan.mayuworld.com',
    });

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as RewritesShape;
    expect(rewrites.beforeFiles).toEqual([]);
  });

  it('does not fail configuration loading when the zone is enabled without an origin', () => {
    const result = runWithProvider('cloudflare', {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    });

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as RewritesShape;
    expect(rewrites.beforeFiles).toEqual([]);
  });

  it('never registers Scripts rewrites on Cloudflare (proxy.ts owns the zone)', () => {
    const result = runWithProvider('cloudflare', {
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'http://127.0.0.1:3002',
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      WORKSHOP_ZONE_ORIGIN: 'http://127.0.0.1:3001',
    });

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as RewritesShape;
    expect(rewrites.beforeFiles).toEqual(workshopRewritesFor('http://127.0.0.1:3001'));
  });

  it('keeps the Vercel provider semantics unchanged', () => {
    const result = runWithProvider('vercel', {
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
      WORKSHOP_ZONE_ORIGIN: 'https://workshop.example',
      NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://assets.example',
    });

    expect(result.status).toBe(0);
    const rewrites = JSON.parse(result.stdout ?? '') as RewritesShape;
    expect(rewrites.beforeFiles).toEqual(
      workshopRewritesFor('https://workshop.example'),
    );
  });
});
