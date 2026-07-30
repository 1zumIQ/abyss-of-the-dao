import { describe, expect, it } from 'vitest';

import {
  resolvePlatformProvider,
} from '@daoyuan/schema/platform-provider';

describe('resolvePlatformProvider', () => {
  it.each(['cloudflare', 'vercel'] as const)(
    'accepts the explicit %s provider',
    (provider) => {
      expect(resolvePlatformProvider({
        DAOYUAN_WIKI_PLATFORM_PROVIDER: provider,
      }, 'DAOYUAN_WIKI_PLATFORM_PROVIDER')).toBe(provider);
      expect(resolvePlatformProvider({
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: provider,
      }, 'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER')).toBe(provider);
    },
  );

  it.each([undefined, '', 'auto', 'next'])(
    'fails closed for the ambiguous or unsupported value %s',
    (provider) => {
      expect(() => resolvePlatformProvider({
        DAOYUAN_WORKSHOP_PLATFORM_PROVIDER: provider,
      }, 'DAOYUAN_WORKSHOP_PLATFORM_PROVIDER')).toThrow(
        'Invalid platform selection: DAOYUAN_WORKSHOP_PLATFORM_PROVIDER',
      );
    },
  );
});
