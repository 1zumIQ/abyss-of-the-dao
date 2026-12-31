import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as routeCopy } from '@/app/composition/route-messages';
import { translate } from '@daoyuan/i18n/core';
import { render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { messages as navigationMessages } from '@/features/lore/navigation-messages';

import LoreEntryRoutePage, { generateMetadata } from './page';

// Showing an entry and the unknown-version 404 are shared with the Modal and embed routes: see lore-entry-routes.test.tsx.

const t = (key: keyof typeof navigationMessages.en) => translate(navigationMessages, 'en', key);

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

describe('lore entry route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });


  it('links the next entry of the category', async () => {
    render(await LoreEntryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系', entry: '10-境界' }) }));

    const navigation = screen.getByRole('navigation', { name: t('loreEntryNavigation') });
    const next = within(navigation).getByRole('link', { name: (name) => name.startsWith(t('nextEntry')) });
    expect(next).toHaveTextContent('神识');
    expect(next).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/14-%E7%A5%9E%E8%AF%86');
  });

  it('links lore terms in lore markdown to ordinary detail pages', async () => {
    render(await LoreEntryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系', entry: '10-境界' }) }));

    expect(screen.getAllByRole('link', { name: '炼气期' }).some((link) => (
      link.getAttribute('href') === '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F'
    ))).toBe(true);
  });

  it('links character names in lore markdown to ordinary character detail pages', async () => {
    render(await LoreEntryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '宗门体系', entry: '5-仙界关键人物' }) }));

    expect(screen.getByRole('link', { name: '林若悠' })).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
  });

  it('returns not found for non-canonical category or entry slugs', async () => {
    await expect(
      LoreEntryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '势力', entry: '10-境界' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(
      LoreEntryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系', entry: '10-随便写' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for canonical lore entries', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系', entry: '10-境界' }) });

    expect(metadata.title).toBe(formatWikiTitle('境界', '境界体系', '5.1'));
    expect(metadata.description).toBe('修士修为阶位，分凡境与仙境，直接影响实力差距判断。');
    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
    expect(metadata.openGraph?.title).toBe(formatWikiTitle('境界'));
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('omits the Markdown alternate while preserving canonical HTML metadata when disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系', entry: '10-境界' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(metadata.alternates?.types).toBeUndefined();
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('uses a localized description when a non-indexed lore entry has no authored summary', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({
        locale: 'zh',
        version: 'v52',
        category: '境界体系',
        entry: '138-仙界飞升',
      }),
    });

    expect(metadata.description).toBe(
      translate(routeCopy, 'zh', 'loreEntryDescription', { p0: '5.2', p1: '仙界飞升', p2: '境界体系' }),
    );
  });
});
