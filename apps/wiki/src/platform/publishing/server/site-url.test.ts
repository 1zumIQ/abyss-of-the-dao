import { describe, expect, it } from 'vitest';

import { resolveMetadataBaseUrl } from './site-url';

describe('resolveMetadataBaseUrl', () => {
  it.each([
    ['uses an invalid fixture origin for local metadata without a configured site', {}, 'https://daoyuan.invalid'],
    ['uses an explicit public site URL', {
      NEXT_PUBLIC_SITE_URL: 'https://dao.example.com',
      DAOYUAN_ENVIRONMENT: 'preview',
    }, 'https://dao.example.com'],
  ])('%s', (_case, env, expected) => {
    expect(resolveMetadataBaseUrl(env)).toEqual(new URL(expected));
  });

  it('requires the explicit site URL in the Cloudflare runtime', () => {
    expect(() => resolveMetadataBaseUrl({
      DAOYUAN_ENVIRONMENT: 'preview',
    })).toThrow('NEXT_PUBLIC_SITE_URL is required for the Cloudflare Wiki runtime.');
  });
});
