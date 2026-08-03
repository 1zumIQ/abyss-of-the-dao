import { describe, expect, it } from 'vitest';

import {
  parseWikiWorkersBuildInput,
  resolveWikiWorkersBuildArtifactPath,
  wikiWorkersBuildCheckArguments,
  wikiWorkersBuildEnvironment,
  wikiWorkersDeployArguments,
} from './workers-builds';

const BUILD_INPUT = Object.freeze({
  DAOYUAN_ENVIRONMENT: 'preview',
  DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
  DAOYUAN_ASSET_ORIGIN: 'https://assets.example',
  DAOYUAN_ENABLE_AGENT_FRIENDLY: 'true',
  NEXT_PUBLIC_SITE_URL: 'https://preview.cf.daoyuan.mayuworld.com',
  NEXT_PUBLIC_CANONICAL_ORIGIN: 'https://preview.cf.daoyuan.mayuworld.com',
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
