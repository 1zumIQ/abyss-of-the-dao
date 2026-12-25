import { translate } from '@daoyuan/i18n/core';
import { WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as galleryCopy } from '@/features/gallery/gallery-client-messages';
import { sharePageMessages } from './share-page';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/cache', () => import('vinext/shims/cache'));
import { provider } from '@/tooling/testing/render-with-providers';
import { screen } from '@testing-library/react';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import { TestNotificationProvider } from '@daoyuan/notifications/testing/notification-owner';
import SharePage, { dynamic, generateMetadata, revalidate } from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/platform/sharing/landing';

const mockResolveCachedDirectShareLanding = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: pushMock, replace: vi.fn(), back: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: vi.fn() }),
}));

vi.mock('@/platform/sharing/landing', async () => {
  const actual = await vi.importActual<typeof import('@/platform/sharing/landing')>(
    '@/platform/sharing/landing',
  );
  return {
    ...actual,
    resolveCachedDirectShareLanding: (...args: unknown[]) => mockResolveCachedDirectShareLanding(...args),
  };
});

function renderSharePage(node: React.ReactNode, locale: Locale = 'en') {
  return renderWithProviders(node, {
    providers: [
      provider(LocaleProvider, { initialLocale: locale }),
      provider(TestNotificationProvider),
      provider(ToastProvider),
      provider(UserPreferencesProvider, { initialVersion: 'v51' }),
      provider(ModalInteractionProvider),
    ],
  });
}

const readyResult = {
  kind: 'ready',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB',
  shareLanding: {
    kind: 'character',
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: 'A+B',
  },
} satisfies ReadyShareLanding;

describe('/share page', () => {
  beforeEach(() => {
    mockResolveCachedDirectShareLanding.mockReset();
    pushMock.mockClear();
    window.history.replaceState({}, '', '/share');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opts the share landing page into request-time rendering', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(revalidate).toBe(0);
  });

  it.each([
    ['en', formatWikiTitle(translate(sharePageMessages, 'en', 'characterLoreExcerpt', { name: '林若悠' })), ''],
    ['zh', formatWikiTitle(translate(sharePageMessages, 'zh', 'characterLoreExcerpt', { name: '林若悠' })), '/zh'],
  ])('generates %s direct-share metadata while preserving authored content', async (locale, title, prefix) => {
    const pageUrl = `${prefix}/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB`;
    const ogImageUrl = `${readyResult.ogImagePath}&lang=${locale}`;
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2', message: 'A+B' }),
    });

    expect(metadata).toMatchObject({
      title,
      description: readyResult.description,
      alternates: {
        canonical: pageUrl,
      },
      openGraph: {
        type: 'website',
        url: pageUrl,
        siteName: WIKI_SITE_NAME,
        title,
        description: readyResult.description,
        images: [
          {
            url: ogImageUrl,
            width: 1200,
            height: 630,
            alt: title,
            type: 'image/png',
          },
        ],
      },
      twitter: {
        card: 'summary_large_image',
        title,
        description: readyResult.description,
        images: [ogImageUrl],
      },
    });
    expect(mockResolveCachedDirectShareLanding).toHaveBeenCalledWith('name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB');
  });

  it('renders ready direct shares as the background gallery without client navigation', async () => {
    // These pages read no configured Applause store, so each render notes the missing rankings.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    renderSharePage(await SharePage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2', message: 'A+B' }),
    }));

    await screen.findByText(galleryCopy.en.daoyuanCharacterCatalog);
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/share');
  });

  it.each([
    ['en', 'Share link expired'],
    ['zh', '分享链接已过期'],
  ] as const)('renders a %s expired-share toast without opening a modal', async (locale, toast) => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    renderSharePage(await SharePage({
      params: Promise.resolve({ locale }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49' }),
    }), locale);

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(toast);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('uses notFound for invalid direct share params', async () => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce({ kind: 'invalid' } satisfies ShareLandingResult);

    await expect(SharePage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'latest' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
