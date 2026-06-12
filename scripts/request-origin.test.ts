import { stubEnv, stubGlobal, unstubAllEnvs, unstubAllGlobals } from '#test/helpers';
import { getRequestOrigin } from '../src/server/request-url';

describe('request origin resolution', () => {
  afterEach(() => {
    unstubAllEnvs();
  });

  it('uses the branch preview URL for Vercel devtool requests in preview deployments', () => {
    stubEnv('VERCEL_ENV', 'preview');
    stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'dao.example.com');
    stubEnv('VERCEL_BRANCH_URL', 'abyss-of-the-dao-git-dev-mayuworld.vercel.app');
    stubEnv('VERCEL_URL', 'abyss-of-the-dao-abc123-mayuworld.vercel.app');

    const origin = getRequestOrigin(new Request('https://vercel.com/api/og?name=苏媚'));

    expect(origin).toBe('https://abyss-of-the-dao-git-dev-mayuworld.vercel.app');
  });

  it('falls back to the generated deployment URL for Vercel devtool preview requests', () => {
    stubEnv('VERCEL_ENV', 'preview');
    stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'dao.example.com');
    stubEnv('VERCEL_URL', 'abyss-of-the-dao-abc123-mayuworld.vercel.app');

    const origin = getRequestOrigin(new Request('https://www.vercel.com/api/og?name=苏媚'));

    expect(origin).toBe('https://abyss-of-the-dao-abc123-mayuworld.vercel.app');
  });

  it('keeps the production URL for Vercel devtool requests in production deployments', () => {
    stubEnv('VERCEL_ENV', 'production');
    stubEnv('VERCEL_PROJECT_PRODUCTION_URL', 'dao.example.com');
    stubEnv('VERCEL_BRANCH_URL', 'abyss-of-the-dao-git-dev-mayuworld.vercel.app');
    stubEnv('VERCEL_URL', 'abyss-of-the-dao-prod-mayuworld.vercel.app');

    const origin = getRequestOrigin(new Request('https://vercel.com/api/og?name=苏媚'));

    expect(origin).toBe('https://dao.example.com');
  });
});
