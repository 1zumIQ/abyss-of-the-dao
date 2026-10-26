import { describe, expect, it } from 'vitest';

import { resolveMetadataBaseUrl } from './site-url';

describe('resolveMetadataBaseUrl', () => {
  it.each([
    ['uses an invalid fixture origin for local metadata without a configured site', {}, 'https://daoyuan.invalid'],
    ['uses an explicit public site URL', {
      NEXT_PUBLIC_SITE_URL: 'https://dao.example.com',
      VERCEL_ENV: 'preview',
      VERCEL_BRANCH_URL: 'branch.example.vercel.app',
    }, 'https://dao.example.com'],
    ['prefers branch preview URLs in preview deployments', {
      VERCEL_ENV: 'preview',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      VERCEL_BRANCH_URL: 'branch.example.vercel.app',
      VERCEL_URL: 'deployment.example.vercel.app',
    }, 'https://branch.example.vercel.app'],
    ['ignores unique deployment URLs when a stable preview URL is unavailable', {
      VERCEL_ENV: 'preview',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      VERCEL_URL: 'deployment.example.vercel.app',
    }, 'https://production.example.com'],
    ['prefers production URLs in production deployments', {
      VERCEL_ENV: 'production',
      VERCEL_PROJECT_PRODUCTION_URL: 'production.example.com',
      VERCEL_BRANCH_URL: 'branch.example.vercel.app',
      VERCEL_URL: 'deployment.example.vercel.app',
    }, 'https://production.example.com'],
  ])('%s', (_case, env, expected) => {
    expect(resolveMetadataBaseUrl(env)).toEqual(new URL(expected));
  });

  it('fails closed when a stable production URL is unavailable', () => {
    expect(() => resolveMetadataBaseUrl({
      VERCEL_ENV: 'production',
      VERCEL_URL: 'deployment.example.vercel.app',
    })).toThrow('A stable Wiki site URL is required.');
  });

  it('requires the explicit site URL in the Cloudflare runtime', () => {
    expect(() => resolveMetadataBaseUrl({
      DAOYUAN_ENVIRONMENT: 'preview',
      VERCEL_BRANCH_URL: 'branch.example.vercel.app',
    })).toThrow('NEXT_PUBLIC_SITE_URL is required for the Cloudflare Wiki runtime.');
  });
});
