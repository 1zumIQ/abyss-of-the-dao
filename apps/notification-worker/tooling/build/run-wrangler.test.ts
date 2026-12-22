import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';

import { materializeWranglerConfig, notificationWranglerConfig, parseDeploymentInput, wranglerArguments } from './run-wrangler';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const ACCOUNT_ID = 'a'.repeat(32);

function input(target: 'preview' | 'production') {
  return { CLOUDFLARE_ACCOUNT_ID: ACCOUNT_ID, DAOYUAN_ENVIRONMENT: target, DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET };
}

const config = {
  $schema: '../../node_modules/wrangler/config-schema.json',
  main: 'src/cloudflare-worker.ts',
  alias: { 'server-only': './src/server-only-marker.ts' },
  vars: { DAOYUAN_ENVIRONMENT: 'production' },
  env: { preview: { name: 'daoyuan-notifications-preview', vars: { DAOYUAN_ENVIRONMENT: 'preview' } } },
};

it('uses the same private Preview origin for the notification route and session verification', () => {
  vi.stubEnv('DAOYUAN_PREVIEW_ORIGIN', 'https://acceptance.example.org');
  try {
    const worker = notificationWranglerConfig('preview', fileURLToPath(new URL('../..', import.meta.url)));
    expect(worker.env?.preview?.routes).toEqual([{ pattern: 'acceptance.example.org/api/notifications*', zone_name: 'mayuworld.com' }]);
    expect(worker.env?.preview?.vars?.DAOYUAN_AUTH_ORIGIN).toBe('https://acceptance.example.org');
  } finally {
    vi.unstubAllEnvs();
  }
});

// Input errors are plain operator errors listing each invalid variable as "- NAME"
// (no code field), so the tests pin the variable name the operator must fix.
describe('parseDeploymentInput', () => {
  it('accepts a file matching its target', () => {
    expect(parseDeploymentInput('preview', input('preview'))).toEqual(input('preview'));
  });

  it('rejects another target\'s file', () => {
    expect(() => parseDeploymentInput('production', input('preview'))).toThrow('- DAOYUAN_ENVIRONMENT');
  });

  it('names an invalid secret without quoting it', () => {
    const short = Buffer.alloc(16, 3).toString('base64');
    const parse = () => parseDeploymentInput('preview', { ...input('preview'), DAOYUAN_AUTH_SESSION_SECRET: short });
    expect(parse).toThrow('- DAOYUAN_AUTH_SESSION_SECRET');
    expect(parse).not.toThrow(short);
  });

  it('rejects a secret the running Worker would reject', () => {
    // Decodes to 32 bytes, but the last character has nonzero spare bits.
    const nonCanonical = `${'A'.repeat(42)}B=`;
    const parse = () => parseDeploymentInput('preview', { ...input('preview'), DAOYUAN_AUTH_SESSION_SECRET: nonCanonical });
    expect(parse).toThrow('- DAOYUAN_AUTH_SESSION_SECRET');
    expect(parse).not.toThrow(nonCanonical);
  });

  it('rejects variables this Worker does not use', () => {
    expect(() => parseDeploymentInput('preview', { ...input('preview'), KV_REST_API_TOKEN: 'value' })).toThrow(/^- KV_REST_API_TOKEN$/mu);
  });
});

describe('materializeWranglerConfig', () => {
  it('adds the secret to Preview vars only', () => {
    const result = materializeWranglerConfig('preview', config, parseDeploymentInput('preview', input('preview')), '/app');
    expect(result.env?.preview?.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'preview', DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET });
    expect(result.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'production' });
  });

  it('adds the secret to top-level vars for Production', () => {
    const result = materializeWranglerConfig('production', config, parseDeploymentInput('production', input('production')), '/app');
    expect(result.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'production', DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET });
    expect(result.env?.preview?.vars).toEqual({ DAOYUAN_ENVIRONMENT: 'preview' });
  });

  it('keeps paths valid from a temporary directory', () => {
    const result = materializeWranglerConfig('preview', config, parseDeploymentInput('preview', input('preview')), '/app');
    expect(result).toMatchObject({
      account_id: ACCOUNT_ID,
      main: '/app/src/cloudflare-worker.ts',
      alias: { 'server-only': '/app/src/server-only-marker.ts' },
    });
    expect(result).not.toHaveProperty('$schema');
  });
});

describe('wranglerArguments', () => {
  it('selects Preview and writes dry runs to dist', () => {
    expect(wranglerArguments('preview', 'check', '/tmp/x', '/app')).toEqual([
      'deploy', '--dry-run', '--outdir', '/app/dist', '--config', '/tmp/x/wrangler.json', '--cwd', '/app', '--env=preview',
    ]);
  });

  it('selects the top-level environment for Production', () => {
    expect(wranglerArguments('', 'deploy', '/tmp/x', '/app')).toEqual([
      'deploy', '--config', '/tmp/x/wrangler.json', '--cwd', '/app', '--env=',
    ]);
  });
});
