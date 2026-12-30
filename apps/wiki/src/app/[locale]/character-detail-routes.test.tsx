import { beforeEach, describe, expect, it, vi } from 'vitest';

import ModalCharacterPage from './(route-modal)/@modal/(.)[version]/characters/[name]/page';
import CharacterPage from './[version]/characters/[name]/page';
import CharacterEmbedPage from '../(embed)/[locale]/embed/(entry)/[version]/characters/[name]/page';

class NextRedirect extends Error {
  constructor(readonly path: string) {
    super('NEXT_REDIRECT');
  }
}
class NextNotFound extends Error {}

// An unregistered version keeps its 404 out of the response cache.
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
vi.mock('next/headers', () => ({ headers: vi.fn(async () => new Headers()) }));
// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    redirect: (path: string) => {
      throw new NextRedirect(path);
    },
    notFound: () => {
      throw new NextNotFound();
    },
  });
});

const linRuoyouPath = '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';

beforeEach(() => {
  window.localStorage.clear();
});

// The standalone page, the Modal a gallery link intercepts into, and the embed resolve a name alike.
describe.each([
  { route: 'standalone page', page: CharacterPage, canonical: linRuoyouPath },
  { route: 'intercepted Modal', page: ModalCharacterPage, canonical: linRuoyouPath },
  { route: 'embed', page: CharacterEmbedPage, canonical: `/embed${linRuoyouPath}` },
])('the character $route route', ({ page, canonical }) => {
  const open = (version: string, name: string) => page({ params: Promise.resolve({ locale: 'en', version, name }) });

  it('redirects an alias to the character’s canonical path on its own surface', async () => {
    await expect(open('v51', '玉灵宫圣女')).rejects.toMatchObject({ path: canonical });
  });

  it.each([
    ['an unknown version', 'latest', '林若悠'],
    ['an unknown character', 'v51', '不存在的人物'],
  ])('returns not found for %s', async (_case, version, name) => {
    await expect(open(version, name)).rejects.toBeInstanceOf(NextNotFound);
  });
});
