import { describe, expect, it } from 'vitest';
import { encodeCloudflareCacheTag } from '@vinext/cloudflare/cache/cdn-adapter.runtime';

import { createWorkshopProviderCacheHeaders } from './cache-headers';

describe('Workshop provider cache headers', () => {
  it('encodes each invalidation tag independently in one Cache-Tag header', () => {
    const tags = ['registry:all', 'registry:package:mod:author.content'] as const;
    expect(createWorkshopProviderCacheHeaders('public, s-maxage=31536000', tags)).toEqual({
      'Cloudflare-CDN-Cache-Control': 'public, s-maxage=31536000',
      'Cache-Tag': tags.map(encodeCloudflareCacheTag).join(','),
    });
    expect(createWorkshopProviderCacheHeaders('public, s-maxage=11', tags[0])).toEqual({
      'Cloudflare-CDN-Cache-Control': 'public, s-maxage=11',
      'Cache-Tag': encodeCloudflareCacheTag(tags[0]),
    });
  });

  it('keeps private and uncached responses free of invalidation tags', () => {
    expect(createWorkshopProviderCacheHeaders('no-store')).toEqual({
      'Cloudflare-CDN-Cache-Control': 'no-store',
    });
  });
});
