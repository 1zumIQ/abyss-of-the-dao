import { translate } from '@daoyuan/i18n/core';
import { render, screen } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as loreMessages } from '@/features/lore/messages';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';

import ModalLorePage from './(route-modal)/@modal/(.)[version]/lore/[category]/[entry]/page';
import LoreEntryRoutePage from './[version]/lore/[category]/[entry]/page';
import LoreEmbedPage from '../(embed)/[locale]/embed/(entry)/[version]/lore/[category]/[entry]/page';

class NextNotFound extends Error {}

// An unregistered version keeps its 404 out of the response cache.
vi.mock('next/cache', () => ({ cacheLife: vi.fn() }));
// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => {
  const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation');
  return createNextNavigationMock({
    notFound: () => {
      throw new NextNotFound();
    },
    usePathname: vi.fn(() => window.location.pathname),
    useSearchParams: () => new URLSearchParams(window.location.search),
  });
});

const realmEntryPath = '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C';

beforeEach(() => {
  window.sessionStorage.clear();
  window.history.replaceState({}, '', realmEntryPath);
});

type LorePage = (props: { params: Promise<{ locale: string; version: string; category: string; entry: string }> }) => Promise<ReactNode>;

// The standalone page, the Modal a Lore link intercepts into, and the embed show an entry alike.
describe.each([
  { route: 'standalone page', page: LoreEntryRoutePage as LorePage, findEntry: () => screen.findByRole('heading', { name: '境界', level: 1 }) },
  { route: 'intercepted Modal', page: ModalLorePage as LorePage, findEntry: () => screen.findByRole('dialog', { name: '境界' }) },
  { route: 'embed', page: LoreEmbedPage as LorePage, findEntry: () => screen.findByRole('dialog', { name: '境界' }) },
])('the Lore entry $route route', ({ page, findEntry }) => {
  const open = (version: string, category = '境界体系', entry = '10-境界') => page({ params: Promise.resolve({ locale: 'en', version, category, entry }) });

  it('shows an entry without its number or an empty keyword set', async () => {
    render(<ModalInteractionProvider>{await open('v51')}</ModalInteractionProvider>);

    expect(await findEntry()).toBeInTheDocument();
    expect(screen.queryByText('#10')).toBeNull();
    expect(screen.queryByText(translate(loreMessages, 'en', 'keywords'))).toBeNull();
  });

  it('returns not found for an unknown version', async () => {
    await expect(open('latest')).rejects.toBeInstanceOf(NextNotFound);
  });
});
