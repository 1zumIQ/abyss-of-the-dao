import { WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { translate } from '@daoyuan/i18n/core';
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { messages as modalMessages } from '@/features/modal/messages';

import CharacterPage, { generateMetadata } from './page';

// Alias redirects and not-found names are shared with the Modal and embed routes: see character-detail-routes.test.tsx.

// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useParams: vi.fn(() => ({})),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

describe('character detail route', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('renders a canonical character route as a standalone detail page', async () => {
    render(await CharacterPage({ params: Promise.resolve({ locale: 'en', version: 'v51', name: '林若悠' }) }));

    expect(await screen.findByRole('heading', { name: '林若悠', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: translate(modalMessages, 'en', 'detailVersion') })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '顾长枫' })).toHaveAttribute(
      'href',
      '/v51/characters/%E9%A1%BE%E9%95%BF%E6%9E%AB',
    );
  });

  it('generates metadata for canonical character pages', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', name: '林若悠' }) });

    expect(metadata.title).toBe(formatWikiTitle('林若悠', '5.1'));
    expect(metadata.description).toBe('玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。');
    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      {
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51&lang=en',
        width: 1200,
        height: 630,
        alt: formatWikiTitle('林若悠'),
        type: 'image/png',
      },
    ]);
    expect(metadata.openGraph?.description).toBe(metadata.description);
    expect(metadata.twitter?.description).toBe(metadata.description);
  });

  it('omits the Markdown alternate while preserving canonical HTML metadata when disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', name: '林若悠' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toBeUndefined();
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('canonicalizes alias metadata URLs without exposing alias paths', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', name: '玉灵宫圣女' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51&lang=en',
        alt: formatWikiTitle('林若悠'),
      }),
    ]);
  });

  it.each([
    { locale: 'en', canonical: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', ogLocale: 'en_US', ogAlternate: 'zh_CN' },
    { locale: 'zh', canonical: '/zh/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', ogLocale: 'zh_CN', ogAlternate: 'en_US' },
  ])('names the $locale address canonical and both languages as hreflang alternates', async ({ locale, canonical, ogLocale, ogAlternate }) => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ locale, version: 'v51', name: '林若悠' }) });

    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.alternates?.languages).toEqual({
      en: '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      zh: '/zh/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      'x-default': '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph).toMatchObject({
      url: canonical,
      siteName: WIKI_SITE_NAME,
      locale: ogLocale,
      alternateLocale: [ogAlternate],
    });
  });
});
