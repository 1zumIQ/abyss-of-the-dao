import { afterEach, describe, expect, it, vi } from 'vitest';
import { getRequestOrigin } from '@/platform/http/server';

describe('request origin resolution', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(['vercel.com', 'www.vercel.com'])(
    'passes %s devtool requests through unadapted in the Cloudflare provider runtime',
    (host) => {
      vi.stubEnv('VERCEL_ENV', 'preview');
      vi.stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'dao.example.com');
      vi.stubEnv('VERCEL_BRANCH_URL', 'abyss-of-the-dao-git-dev-mayuworld.vercel.app');
      vi.stubEnv('VERCEL_URL', 'abyss-of-the-dao-abc123-mayuworld.vercel.app');

      const origin = getRequestOrigin(new Request(`https://${host}/api/og?name=苏媚`));

      expect(origin).toBe(`https://${host}`);
    },
  );
});
