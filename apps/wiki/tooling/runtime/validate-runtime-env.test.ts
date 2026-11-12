import { describe, expect, it } from 'vitest';
import { validateRuntimeEnvironment } from './validate-runtime-env';

const SESSION_SECRET = Buffer.alloc(32, 3).toString('base64');
const HMAC_SECRET = Buffer.alloc(32, 7).toString('base64');

function validEnv(overrides: Record<string, string | undefined> = {}) {
  return {
    DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    DAOYUAN_ENVIRONMENT: 'development',
    DAOYUAN_AUTH_SESSION_SECRET: SESSION_SECRET,
    DAOYUAN_AUTH_ORIGIN: 'http://127.0.0.1:3000',
    DAOYUAN_DISCORD_CLIENT_ID: '123456789012345678',
    DAOYUAN_DISCORD_CLIENT_SECRET: 'discord-secret-sentinel',
    CONSUMER_SUBJECT_HMAC_SECRET: HMAC_SECRET,
    KV_REST_API_URL: 'https://redis-secret-host.example',
    KV_REST_API_TOKEN: 'redis-token-sentinel',
    ...overrides,
  };
}

describe('runtime environment validation', () => {
  it('accepts the complete Auth, Applause, and Redis contract', () => {
    expect(validateRuntimeEnvironment(validEnv())).toEqual([]);
  });

  it('requires Cloudflare Web Analytics outside development', () => {
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
    }))).toContainEqual({
      category: 'Analytics',
      variable: 'CLOUDFLARE_WEB_ANALYTICS_TOKEN',
    });
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'preview-token',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.daoyuan.example',
      DAOYUAN_FONT_ORIGIN: 'https://fonts.daoyuan.example',
    }))).toEqual([]);
  });

  it('selects the legacy Vercel asset and font contracts without Cloudflare Analytics', () => {
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel',
      DAOYUAN_ENVIRONMENT: undefined,
      VERCEL_ENV: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
      NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://cdn.daoyuan.example',
      NEXT_PUBLIC_FONT_CDN_BASE_URL: 'https://fonts.daoyuan.example',
    }))).toEqual([]);
  });

  it('requires the selected font origin outside development', () => {
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_ENVIRONMENT: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
      CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'preview-token',
      DAOYUAN_ASSET_ORIGIN: 'https://assets.daoyuan.example',
    }))).toEqual([
      { category: 'Fonts', variable: 'DAOYUAN_FONT_ORIGIN' },
    ]);
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'vercel',
      DAOYUAN_ENVIRONMENT: undefined,
      VERCEL_ENV: 'preview',
      DAOYUAN_AUTH_ORIGIN: 'https://preview.daoyuan.example',
      NEXT_PUBLIC_ASSET_CDN_BASE_URL: 'https://cdn.daoyuan.example',
    }))).toEqual([
      { category: 'Fonts', variable: 'NEXT_PUBLIC_FONT_CDN_BASE_URL' },
    ]);
  });

  it('accepts the agent-friendly flag only when unset, true or false', () => {
    for (const value of [undefined, 'true', 'false']) {
      expect(validateRuntimeEnvironment(validEnv({ DAOYUAN_ENABLE_AGENT_FRIENDLY: value }))).toEqual([]);
    }
    expect(validateRuntimeEnvironment(validEnv({ DAOYUAN_ENABLE_AGENT_FRIENDLY: 'enabled' }))).toEqual([
      { category: 'Publishing', variable: 'DAOYUAN_ENABLE_AGENT_FRIENDLY' },
    ]);
  });

  it('accepts the catalog source switch only when unset, assets or kv', () => {
    for (const value of [undefined, 'assets', 'kv']) {
      expect(validateRuntimeEnvironment(validEnv({ DAOYUAN_WIKI_DATASET_SOURCE: value }))).toEqual([]);
    }
    for (const value of ['', 'KV', 'r2']) {
      expect(validateRuntimeEnvironment(validEnv({ DAOYUAN_WIKI_DATASET_SOURCE: value }))).toEqual([
        { category: 'Catalog', variable: 'DAOYUAN_WIKI_DATASET_SOURCE' },
      ]);
    }
  });

  it('keeps the applause secret out of the Auth schema', () => {
    expect(validateRuntimeEnvironment(validEnv({ CONSUMER_SUBJECT_HMAC_SECRET: undefined }))).toEqual([
      { category: 'Applause', variable: 'CONSUMER_SUBJECT_HMAC_SECRET' },
    ]);
  });

  it('does not misreport a valid development origin when the session secret is invalid', () => {
    expect(validateRuntimeEnvironment(validEnv({
      DAOYUAN_AUTH_SESSION_SECRET: 'invalid-session-secret',
    }))).toEqual([
      { category: 'Auth', variable: 'DAOYUAN_AUTH_SESSION_SECRET' },
    ]);
  });

  it('aggregates every invalid variable without exposing its value', () => {
    const env = validEnv({
      DAOYUAN_AUTH_SESSION_SECRET: 'session-secret-sentinel',
      DAOYUAN_AUTH_ORIGIN: 'https://user:password@example.com/path',
      DAOYUAN_DISCORD_CLIENT_ID: 'discord-id-sentinel',
      DAOYUAN_DISCORD_CLIENT_SECRET: ' discord-secret-sentinel ',
      CONSUMER_SUBJECT_HMAC_SECRET: 'hmac-secret-sentinel',
      KV_REST_API_URL: 'https://user:password@redis-secret-host.example?token=secret',
      KV_REST_API_TOKEN: ' redis-token-sentinel ',
    });
    const issues = validateRuntimeEnvironment(env);
    const output = JSON.stringify(issues);

    expect(issues).toContainEqual({ category: 'Auth', variable: 'DAOYUAN_AUTH_SESSION_SECRET' });
    expect(issues).toContainEqual({ category: 'Auth', variable: 'DAOYUAN_AUTH_ORIGIN' });
    expect(issues).toContainEqual({ category: 'Auth', variable: 'DAOYUAN_DISCORD_CLIENT_ID' });
    expect(issues).toContainEqual({ category: 'Auth', variable: 'DAOYUAN_DISCORD_CLIENT_SECRET' });
    expect(issues).toContainEqual({ category: 'Applause', variable: 'CONSUMER_SUBJECT_HMAC_SECRET' });
    expect(issues).toContainEqual({ category: 'Redis', variable: 'KV_REST_API_URL' });
    expect(issues).toContainEqual({ category: 'Redis', variable: 'KV_REST_API_TOKEN' });
    for (const sentinel of [
      'session-secret-sentinel',
      'user:password',
      'discord-id-sentinel',
      'discord-secret-sentinel',
      'hmac-secret-sentinel',
      'redis-secret-host',
      'redis-token-sentinel',
    ]) expect(output).not.toContain(sentinel);
  });
});
