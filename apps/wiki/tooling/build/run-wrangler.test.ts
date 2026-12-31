import { describe, expect, it } from 'vitest';

import {
  deploymentOriginFromWranglerConfig,
  materializeWranglerConfig,
  parseDeploymentInput,
  wranglerArguments,
} from './run-wrangler';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const HMAC_SECRET = Buffer.alloc(32, 7).toString('base64');
const READINESS_SECRET = Buffer.alloc(32, 9).toString('base64url');
const TARGET_ORIGINS = {
  preview: 'https://preview.example.com',
  production: 'https://daoyuan.mayuworld.com',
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
    CONSUMER_SUBJECT_HMAC_SECRET: HMAC_SECRET,
    APPLAUSE_CRON_TOKEN: 'cron-token',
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
    DAOYUAN_FONT_ORIGIN: 'https://fonts.example',
    DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
    CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
  };
}

// Input errors are plain operator errors listing each invalid variable as "- NAME"
// (no code field), so the tests pin the variable name the operator must fix.
describe('Cloudflare Wrangler command boundary', () => {
  it('derives each public origin from its Wrangler custom domain route', () => {
    const config = {
      routes: [{ pattern: 'daoyuan.mayuworld.com', custom_domain: true }],
      env: {
        preview: {
          routes: [{
            pattern: 'preview.example.com',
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
      keep_vars: true,
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{ pattern: 'unexpected.example', custom_domain: true }],
    }, input, '/tmp/wiki')).toThrow('route does not match deployment input');
  });

  it('materializes one flat environment with plaintext Worker vars', () => {
    const input = parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    );
    const config = materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      keep_vars: true,
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{
        pattern: 'preview.example.com',
        custom_domain: true,
      }],
    }, input, '/tmp/wiki');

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

  it('materializes every runtime value as a plaintext Worker var', () => {
    const input = parseDeploymentInput(
      'production',
      deploymentInput('production'),
      TARGET_ORIGINS.production,
    );
    const config = materializeWranglerConfig('production', {
      name: 'daoyuan-wiki',
      keep_vars: true,
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{
        pattern: 'daoyuan.mayuworld.com',
        custom_domain: true,
      }],
    }, input, '/tmp/wiki');

    const { CLOUDFLARE_ACCOUNT_ID: _account, ...variables } = input;
    expect(config.vars).toEqual(variables);
    expect(config.vars).toMatchObject({
      DAOYUAN_ENVIRONMENT: 'production',
      DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
      KV_REST_API_URL: 'https://redis.example',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
    });
  });

  it('replaces stale built runtime values with the selected dotenv input', () => {
    const input = parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    );
    const config = materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      keep_vars: true,
      main: 'index.js',
      assets: {
        binding: 'ASSETS',
        directory: '../client',
      },
      routes: [{
        pattern: 'preview.example.com',
        custom_domain: true,
      }],
      vars: {
        DAOYUAN_AUTH_SESSION_SECRET: 'leaked-value',
        DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN: 'https://workshop-assets.example',
      },
    }, input, '/tmp/wiki');

    expect(config.vars).toHaveProperty(
      'DAOYUAN_AUTH_SESSION_SECRET',
      SESSION_SECRET,
    );
    expect(config).not.toHaveProperty('secrets');
    expect(config.vars).toHaveProperty('DAOYUAN_WORKSHOP_PUBLIC_BLOB_ORIGIN', 'https://workshop-assets.example');
  });

  it('omits target-absent optional values from plaintext vars', () => {
    const production = materializeWranglerConfig('production', {
      name: 'daoyuan-wiki',
      keep_vars: true,
      main: 'index.js',
      assets: { binding: 'ASSETS', directory: '../client' },
      routes: [{ pattern: 'daoyuan.mayuworld.com', custom_domain: true }],
    }, parseDeploymentInput(
      'production',
      deploymentInput('production'),
      TARGET_ORIGINS.production,
    ), '/tmp/wiki');
    const preview = materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      keep_vars: true,
      main: 'index.js',
      assets: { binding: 'ASSETS', directory: '../client' },
      routes: [{
        pattern: 'preview.example.com',
        custom_domain: true,
      }],
    }, parseDeploymentInput(
      'preview',
      deploymentInput('preview'),
      TARGET_ORIGINS.preview,
    ), '/tmp/wiki');

    expect(production.vars).toHaveProperty(
      'DAOYUAN_PRODUCTION_READINESS_SECRET',
      READINESS_SECRET,
    );
    expect(preview.vars).not.toHaveProperty('DAOYUAN_PRODUCTION_READINESS_SECRET');
    // The same 32 bytes with nonzero unused bits in the final character.
    expect(() => parseDeploymentInput('production', {
      ...deploymentInput('production'),
      DAOYUAN_PRODUCTION_READINESS_SECRET: `${READINESS_SECRET.slice(0, -1)}l`,
    }, TARGET_ORIGINS.production)).toThrow('DAOYUAN_PRODUCTION_READINESS_SECRET');
  });

  it.each(['kv', 'assets', ''])('rejects the retired catalog source switch set to %j by name', (value) => {
    expect(() => parseDeploymentInput(
      'preview',
      { ...deploymentInput('preview'), DAOYUAN_WIKI_DATASET_SOURCE: value },
      TARGET_ORIGINS.preview,
    )).toThrow('DAOYUAN_WIKI_DATASET_SOURCE');
  });

  it('uploads the fully materialized temporary config without a secrets file', () => {
    const args = wranglerArguments('upload', '/tmp/daoyuan-wrangler-test');

    expect(args.slice(0, 2)).toEqual(['versions', 'upload']);
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args).not.toContain('--secrets-file');
  });

  it('materializes the Sentry reporter variables and rejects an enabled reporter without a valid DSN', () => {
    const input = parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public_key@sentry.example/42',
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'false',
      NEXT_PUBLIC_SENTRY_DSN: '',
    }, TARGET_ORIGINS.preview);
    const config = materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      keep_vars: true,
      main: 'index.js',
      assets: { binding: 'ASSETS', directory: '../client' },
      routes: [{ pattern: 'preview.example.com', custom_domain: true }],
    }, input, '/tmp/wiki');
    expect(config.vars).toMatchObject({
      DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      SENTRY_DSN: 'https://public_key@sentry.example/42',
    });

    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
    }, TARGET_ORIGINS.preview)).toThrow(/^- SENTRY_DSN$/mu);
    expect(() => parseDeploymentInput('preview', {
      ...deploymentInput('preview'),
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'invalid',
    }, TARGET_ORIGINS.preview)).toThrow('NEXT_PUBLIC_SENTRY_DSN');
  });

  it('names an empty origin variable like any other invalid one', () => {
    expect(() => parseDeploymentInput(
      'preview',
      { ...deploymentInput('preview'), KV_REST_API_URL: '' },
      TARGET_ORIGINS.preview,
    )).toThrow(expect.objectContaining({ variables: ['KV_REST_API_URL'] }));
  });

  it('rejects a built Worker entry outside its build output', () => {
    const input = parseDeploymentInput('preview', deploymentInput('preview'), TARGET_ORIGINS.preview);
    expect(() => materializeWranglerConfig('preview', {
      name: 'daoyuan-wiki-preview',
      keep_vars: true,
      main: '../../src/index.js',
      assets: { binding: 'ASSETS', directory: '../client' },
      routes: [{ pattern: 'preview.example.com', custom_domain: true }],
    }, input, '/tmp/wiki')).toThrow('artifact path is invalid');
  });

  it('names each variable the deployment input does not accept', () => {
    const input = {
      ...deploymentInput('production'),
      DAOYUAN_SCRIPTS_ZONE_ENABLED: 'true',
      SCRIPTS_ZONE_ORIGIN: 'https://scripts.example',
    };

    expect(() => parseDeploymentInput('production', input, TARGET_ORIGINS.production))
      .toThrow(/^- DAOYUAN_SCRIPTS_ZONE_ENABLED\n- SCRIPTS_ZONE_ORIGIN$/mu);
  });

  it('checks a candidate version through a dry-run upload', () => {
    const args = wranglerArguments('check', '/tmp/daoyuan-wrangler-test');

    expect(args.slice(0, 3)).toEqual(['versions', 'upload', '--dry-run']);
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args).toContain('--strict');
    expect(args[args.indexOf('--preview-alias') + 1]).toBe('candidate');
    expect(args).not.toContain('--secrets-file');
  });

  it('deploys without a secrets file', () => {
    const versionId = '123e4567-e89b-42d3-a456-426614174000';

    expect(wranglerArguments('deploy', '/tmp/daoyuan-wrangler-test', versionId))
      .not.toContain('--secrets-file');
  });

  it('deploys a Worker that does not exist yet from plaintext vars', () => {
    const args = wranglerArguments('deploy', '/tmp/daoyuan-wrangler-test');

    expect(args[0]).toBe('deploy');
    expect(args[args.indexOf('--config') + 1]).toBe(
      '/tmp/daoyuan-wrangler-test/wrangler.json',
    );
    expect(args).not.toContain('--secrets-file');
  });
});
