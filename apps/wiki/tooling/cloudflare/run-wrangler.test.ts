import { describe, expect, it } from 'vitest';

import {
  deploymentOriginFromWranglerConfig,
  materializeWranglerConfig,
  parseDeploymentInput,
  runtimeSecrets,
  parseWorkersBuildInput,
  SECRET_VARIABLES,
  workersBuildsDeployArguments,
  wranglerArguments,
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
  it('decodes the exact Preview Workers Builds selection', () => {
    expect(parseWorkersBuildInput('preview', {
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
      DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
      NEXT_PUBLIC_SITE_URL: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_CANONICAL_ORIGIN: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_LEGACY_ORIGINS: '',
      APPLAUSE_ALLOWED_ORIGINS: '',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
    })).toEqual({
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
      DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
      NEXT_PUBLIC_SITE_URL: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_CANONICAL_ORIGIN: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_LEGACY_ORIGINS: '',
      APPLAUSE_ALLOWED_ORIGINS: '',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
    });
    expect(() => parseWorkersBuildInput('preview', {
      CLOUDFLARE_ACCOUNT_ID: 'a'.repeat(32),
      DAOYUAN_ENVIRONMENT: 'production',
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
      DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
      NEXT_PUBLIC_SITE_URL: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_CANONICAL_ORIGIN: TARGET_ORIGINS.preview,
      NEXT_PUBLIC_LEGACY_ORIGINS: '',
      APPLAUSE_ALLOWED_ORIGINS: '',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
    })).toThrow('Invalid Cloudflare Workers Builds input');
  });

  it('deploys Workers Builds artifacts without re-uploading runtime secrets', () => {
    const args = workersBuildsDeployArguments();

    expect(args).toContain('--keep-vars');
    expect(args).toContain('--strict');
    expect(args).not.toContain('--secrets-file');
  });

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
      KV_REST_API_URL: 'https://redis.example',
    });
    expect(config.vars).not.toHaveProperty('CLOUDFLARE_ACCOUNT_ID');
    expect(config.main).toBe('/tmp/wiki/dist/server/index.js');
    expect(config.assets).toMatchObject({
      directory: '/tmp/wiki/dist/client',
    });
  });

  it('keeps every deployment secret out of plaintext Worker vars', () => {
    const input = parseDeploymentInput(
      'production',
      deploymentInput('production'),
      TARGET_ORIGINS.production,
    );
    const config = materializeWranglerConfig('production', {
      name: 'daoyuan-wiki',
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{
        pattern: 'cf.daoyuan.mayuworld.com',
        custom_domain: true,
      }],
    }, input, '/tmp/wiki/dist/server');

    for (const name of SECRET_VARIABLES) {
      expect(config.vars).not.toHaveProperty(name);
    }
    expect(config.vars).toMatchObject({
      DAOYUAN_ENVIRONMENT: 'production',
      DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
      KV_REST_API_URL: 'https://redis.example',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
    });
  });

  it('refuses to materialize a built Worker config that carries secrets', () => {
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
      routes: [{
        pattern: 'preview.cf.daoyuan.mayuworld.com',
        custom_domain: true,
      }],
      vars: { DAOYUAN_AUTH_SESSION_SECRET: 'leaked-value' },
    }, input, '/tmp/wiki/dist/server')).toThrow(
      'Refusing to materialize secrets into plaintext Worker vars.',
    );
  });

  it('projects exactly the present secrets for the upload secrets file', () => {
    expect(runtimeSecrets(parseDeploymentInput(
      'production',
      deploymentInput('production'),
      TARGET_ORIGINS.production,
    ))).toEqual({
      APPLAUSE_IP_HMAC_SECRET: HMAC_SECRET,
      DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
      DAOYUAN_DISCORD_CLIENT_SECRET: 'discord-value',
      DAOYUAN_PRODUCTION_READINESS_SECRET: READINESS_SECRET,
      KV_REST_API_TOKEN: 'redis-value',
    });
    expect(runtimeSecrets(parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    ))).toEqual({
      APPLAUSE_IP_HMAC_SECRET: HMAC_SECRET,
      DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
      DAOYUAN_DISCORD_CLIENT_SECRET: 'discord-value',
      KV_REST_API_TOKEN: 'redis-value',
    });
  });

  it('uploads secrets through a file inside the temporary config directory', () => {
    const args = wranglerArguments('upload', '/tmp/daoyuan-wrangler-test');

    expect(args.slice(0, 2)).toEqual(['versions', 'upload']);
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args[args.indexOf('--secrets-file') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/secrets.json',
    );
  });

  it('materializes the enabled scripts zone pair into plaintext Worker vars', () => {
    const input = parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'https://scripts.example',
    }, TARGET_ORIGINS.preview);
    expect(input.SCRIPTS_ZONE_ORIGIN).toBe('https://scripts.example');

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
    expect(config.vars).toMatchObject({
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'https://scripts.example',
    });
  });

  it('rejects a partial or insecure scripts zone configuration', () => {
    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
    }, TARGET_ORIGINS.preview)).toThrow('SCRIPTS_ZONE_ORIGIN');
    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      SCRIPTS_ZONE_ORIGIN: 'https://scripts.example',
    }, TARGET_ORIGINS.preview)).toThrow('SCRIPTS_ZONE_ORIGIN');
    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'http://scripts.example',
    }, TARGET_ORIGINS.preview)).toThrow('SCRIPTS_ZONE_ORIGIN');
    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'https://scripts.example/fixtures',
    }, TARGET_ORIGINS.preview)).toThrow('SCRIPTS_ZONE_ORIGIN');
  });

  it('checks a candidate version through a dry-run upload with the secrets file', () => {
    const args = wranglerArguments('check', '/tmp/daoyuan-wrangler-test');

    expect(args.slice(0, 3)).toEqual(['versions', 'upload', '--dry-run']);
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args).toContain('--strict');
    expect(args[args.indexOf('--preview-alias') + 1]).toBe('candidate');
    expect(args[args.indexOf('--secrets-file') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/secrets.json',
    );
  });

  it('deploys and rolls back without a secrets file', () => {
    const versionId = '123e4567-e89b-42d3-a456-426614174000';

    expect(wranglerArguments('deploy', '/tmp/daoyuan-wrangler-test', versionId))
      .not.toContain('--secrets-file');
    expect(wranglerArguments('rollback', '/tmp/daoyuan-wrangler-test', versionId))
      .not.toContain('--secrets-file');
  });

  it('deploys a Worker that does not exist yet with the secrets file', () => {
    const args = wranglerArguments('deploy', '/tmp/daoyuan-wrangler-test');

    expect(args[0]).toBe('deploy');
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args[args.indexOf('--secrets-file') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/secrets.json',
    );
  });
});
