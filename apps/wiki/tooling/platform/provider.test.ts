import { describe, expect, it } from 'vitest';

import {
  WIKI_PLATFORM_PROVIDER_VARIABLE,
  resolveWikiPlatformProvider,
} from './provider.mjs';

describe('Wiki platform selection', () => {
  it.each(['cloudflare', 'vercel'] as const)(
    'accepts the explicit %s provider',
    (provider) => {
      expect(resolveWikiPlatformProvider({
        [WIKI_PLATFORM_PROVIDER_VARIABLE]: provider,
      })).toBe(provider);
    },
  );

  it.each([undefined, '', 'auto', 'next'])(
    'rejects an ambiguous or unsupported provider value',
    (provider) => {
      expect(() => resolveWikiPlatformProvider({
        [WIKI_PLATFORM_PROVIDER_VARIABLE]: provider,
      })).toThrow(
        'Invalid Wiki platform selection: DAOYUAN_WIKI_PLATFORM_PROVIDER',
      );
    },
  );
});
