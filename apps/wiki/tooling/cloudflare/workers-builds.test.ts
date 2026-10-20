import { describe, expect, it } from 'vitest';

import {
  parseWikiWorkersBuildInput,
  resolveWikiWorkersBuildArtifactPath,
  wikiBrowserSentryEnabled,
  wikiServerSentryEnabled,
  wikiWorkersBuildCheckArguments,
  wikiWorkersBuildEnvironment,
  wikiWorkersDeployArguments,
} from './workers-builds';

const BUILD_INPUT = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
  DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
  DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
  NEXT_PUBLIC_SITE_URL: 'https://preview.daoyuan.mayuworld.com',
  NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://preview.daoyuan.mayuworld.com',
  NEXT_PUBLIC_LEGACY_ORIGINS: '',
  APPLAUSE_ALLOWED_ORIGINS: '',
  CLOUDFLARE_WEB_ANALYTICS_TOKEN: 'analytics-token',
} as const);

describe('Wiki Workers Builds boundary', () => {
  it('accepts only the target-explicit public build input', () => {
    expect(parseWikiWorkersBuildInput(BUILD_INPUT)).toEqual(BUILD_INPUT);
    expect(() => parseWikiWorkersBuildInput({
      ...BUILD_INPUT,
      NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://cross-wired.example',
    })).toThrow('Invalid Wiki Workers Builds input');
  });

  it('defaults explicitly disabled origin lists without loading dotenv', () => {
    const input: Record<string, string> = { ...BUILD_INPUT };
    delete input.NEXT_PUBLIC_LEGACY_ORIGINS;
    delete input.APPLAUSE_ALLOWED_ORIGINS;

    expect(parseWikiWorkersBuildInput(input)).toMatchObject({
      NEXT_PUBLIC_LEGACY_ORIGINS: '',
      APPLAUSE_ALLOWED_ORIGINS: '',
    });
  });

  it('removes inherited runtime secrets from the build process', () => {
    const environment = wikiWorkersBuildEnvironment({
      NODE_ENV: 'production',
      PATH: '/bin',
      DAOYUAN_AUTH_SESSION_SECRET: 'must-not-survive',
      KV_REST_API_TOKEN: 'must-not-survive',
      VERCEL_ENV: 'production',
    }, BUILD_INPUT);

    expect(environment).toMatchObject(BUILD_INPUT);
    expect(environment).not.toHaveProperty('DAOYUAN_AUTH_SESSION_SECRET');
    expect(environment).not.toHaveProperty('KV_REST_API_TOKEN');
    expect(environment).not.toHaveProperty('VERCEL_ENV');
  });

  it('builds hidden source maps only for an enabled browser reporter and keeps the upload token out', () => {
    const disabled = wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin', SENTRY_AUTH_TOKEN: 'must-not-survive' }, BUILD_INPUT);
    expect(disabled).not.toHaveProperty('SENTRY_AUTH_TOKEN');
    expect(disabled).not.toHaveProperty('DAOYUAN_SENTRY_SOURCE_MAPS');

    const input = parseWikiWorkersBuildInput({
      ...BUILD_INPUT,
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
    });
    expect(wikiBrowserSentryEnabled(input)).toBe(true);
    const enabled = wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin', SENTRY_AUTH_TOKEN: 'must-not-survive' }, input);
    expect(enabled).toMatchObject({
      DAOYUAN_SENTRY_SOURCE_MAPS: 'true',
      NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'true',
      NEXT_PUBLIC_SENTRY_DSN: 'https://public_key@sentry.example/42',
    });
    expect(enabled).not.toHaveProperty('SENTRY_AUTH_TOKEN');
    expect(wikiBrowserSentryEnabled({ ...input, NEXT_PUBLIC_SENTRY_DSN: 'invalid' })).toBe(false);
    expect(wikiBrowserSentryEnabled({ ...input, NEXT_PUBLIC_DAOYUAN_WIKI_SENTRY_ENABLED: 'false' })).toBe(false);
  });

  it('enables Worker source-map upload only for the exact server flag', () => {
    const input = parseWikiWorkersBuildInput({ ...BUILD_INPUT, DAOYUAN_WIKI_SENTRY_ENABLED: 'true' });
    expect(wikiServerSentryEnabled(input)).toBe(true);
    expect(wikiBrowserSentryEnabled(input)).toBe(false);
    // Server maps are always generated; the browser-map build input stays off.
    expect(wikiWorkersBuildEnvironment({ NODE_ENV: 'production', PATH: '/bin' }, input)).not.toHaveProperty('DAOYUAN_SENTRY_SOURCE_MAPS');
    expect(wikiServerSentryEnabled(parseWikiWorkersBuildInput(BUILD_INPUT))).toBe(false);
    expect(wikiServerSentryEnabled({ ...input, DAOYUAN_WIKI_SENTRY_ENABLED: 'TRUE' })).toBe(false);
  });

  it('preserves dashboard runtime bindings for deploys and preview uploads', () => {
    for (const action of ['deploy', 'upload'] as const) {
      const arguments_ = wikiWorkersDeployArguments(action);
      expect(arguments_).toContain('--keep-vars');
      expect(arguments_).not.toContain('--strict');
      expect(arguments_).not.toContain('--secrets-file');
    }
  });

  it('keeps test-only toolchains outside the hosted build', () => {
    expect(wikiWorkersBuildCheckArguments()).toEqual([
      'run',
      'typecheck',
      'lint',
      '--filter=@daoyuan/wiki...',
    ]);
  });

  it('accepts Vinext sibling assets without allowing dist traversal', () => {
    expect(resolveWikiWorkersBuildArtifactPath('../client', 'dist'))
      .toMatch(/\/apps\/wiki\/dist\/client$/);
    expect(() => resolveWikiWorkersBuildArtifactPath('../../outside', 'dist'))
      .toThrow('Generated Wiki Workers Builds artifact path is invalid');
  });
});
