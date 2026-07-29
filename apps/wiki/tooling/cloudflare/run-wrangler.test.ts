import { describe, expect, it } from 'vitest';

import {
  deploymentOriginFromWranglerConfig,
  materializeWranglerConfig,
  parseDeploymentInput,
} from './run-wrangler';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const HMAC_SECRET = Buffer.alloc(32, 7).toString('base64');
const READINESS_SECRET = Buffer.alloc(32, 9).toString('base64url');
const TARGET_ORIGINS = {
  preview: 'https://preview.cf.daoyuan.mayuworld.com',
  production: 'https://cf.daoyuan.mayuworld.com',
} as const;

function deploymentInput(target: 'preview' | 'production') {
  const origin = TARGET_ORIGINS[target];
  return {
    CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
    DAOYUAN_ENVIRONMENT: target,
    DAOYUAN_AUTH_ORIGIN: origin,
    DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
    DAOYUAN_DISCORD_CLIENT_SECRET: 'discord-value',
    DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
    APPLAUSE_IP_HMAC_SECRET: HMAC_SECRET,
    ...(target === 'production'
      ? { DAOYUAN_PRODUCTION_READINESS_SECRET: READINESS_SECRET }
      : {}),
    KV_REST_API_URL: 'https://redis.example',
    KV_REST_API_TOKEN: 'redis-value',
    NEXT_PUBLIC_SITE_URL: origin,
    NEXT_PUBLIC_CANONICAL_ORIGIN: origin,
    NEXT_PUBLIC_LEGACY_ORIGINS: '',
    APPLAUSE_ALLOWED_ORIGINS: '',
    DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
    DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
    CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
  };
}

describe('Cloudflare Wrangler command boundary', () => {
  it('derives each public origin from its Wrangler custom domain route', () => {
    const config = {
      routes: [{ pattern: 'cf.daoyuan.mayuworld.com', custom_domain: true }],
      env: {
        preview: {
          routes: [{
            pattern: 'preview.cf.daoyuan.mayuworld.com',
            custom_domain: true,
          }],
        },
      },
    };

    expect(deploymentOriginFromWranglerConfig('preview', config)).toBe(
      TARGET_ORIGINS.preview,
    );
    expect(deploymentOriginFromWranglerConfig('production', config)).toBe(
      TARGET_ORIGINS.production,
    );
  });

  it('rejects cross-wired deployment origins without exposing values', () => {
    const input = deploymentInput('preview');
    expect(() => parseDeploymentInput(
      'production',
      input,
      TARGET_ORIGINS.production,
    )).toThrow('DAOYUAN_ENVIRONMENT');
  });

  it('rejects a built Worker whose route differs from its public origin', () => {
    const input = parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    );
    expect(() => materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{ pattern: 'unexpected.example', custom_domain: true }],
    }, input, '/tmp/wiki/dist/server')).toThrow(
      'Built Worker route does not match deployment input.',
    );
  });

  it('materializes one flat environment with plaintext Worker vars', () => {
    const input = parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    );
    const config = materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{
        pattern: 'preview.cf.daoyuan.mayuworld.com',
        custom_domain: true,
      }],
    }, input, '/tmp/wiki/dist/server');

    expect(config.name).toBe('daoyuan-wiki-preview');
    expect(config).not.toHaveProperty('env');
    expect(config).toHaveProperty('account_id', input.CLOUDFLARE_ACCOUNT_ID);
    expect(config.vars).toMatchObject({
      DAOYUAN_ENVIRONMENT: 'preview',
      KV_REST_API_TOKEN: 'redis-value',
    });
    expect(config.vars).not.toHaveProperty('CLOUDFLARE_ACCOUNT_ID');
    expect(config.main).toBe('/tmp/wiki/dist/server/index.js');
    expect(config.assets).toMatchObject({
      directory: '/tmp/wiki/dist/client',
    });
  });
});
