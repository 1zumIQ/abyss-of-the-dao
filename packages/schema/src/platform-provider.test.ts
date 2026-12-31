import { describe, expect, it } from 'vitest';

import { assertCloudflarePlatform } from '@daoyuan/schema/platform-provider';

describe('assertCloudflarePlatform', () => {
  it.each([undefined, '', 'auto', 'next', 'vercel'])(
    'fails closed for the absent or unsupported value %s',
    (provider) => {
      expect(() => { assertCloudflarePlatform({
        DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: provider,
      }, 'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER'); }).toThrow(
        'Invalid platform selection: DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
      );
    },
  );

  it('accepts the explicit selection', () => {
    expect(() => { assertCloudflarePlatform({
      DAOYUAN_WIKI_PLATFORM_PROVIDER: 'cloudflare',
    }, 'DAOYUAN_WIKI_PLATFORM_PROVIDER'); }).not.toThrow();
  });
});
