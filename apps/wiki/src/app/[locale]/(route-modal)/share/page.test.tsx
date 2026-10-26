import { beforeEach, describe, expect, it, vi } from 'vitest';
import { provider } from '@/tooling/testing/render-with-providers';
import { screen } from '@testing-library/react';
import { ModalInteractionProvider } from '@daoyuan/catalog-modal/client';
import { GalleryClientProvider } from '@/modules/catalog/gallery/client/gallery-client-context';
import { UserPreferencesProvider } from '@daoyuan/catalog-preferences/client';
import { fortuneIndexPath } from '@daoyuan/catalog-data/domain/fortune-routes';
import { loreIndexPath } from '@daoyuan/content/lore/routes';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { Locale } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import { TestNotificationProvider } from '@daoyuan/notifications/testing/notification-owner';
import SharePage, { dynamic, generateMetadata, revalidate } from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/modules/catalog/sharing/server';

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

vi.mock('@/modules/catalog/sharing/server', async () => {
  const actual = await vi.importActual<typeof import('@/modules/catalog/sharing/server')>(
    '@/modules/catalog/sharing/server',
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
      provider(GalleryClientProvider, {
        dependencies: {
          openSettings: vi.fn(),
          consumePendingModalTarget: () => undefined,
          resolveFortuneIndexPath: fortuneIndexPath,
          resolveLoreIndexPath: loreIndexPath,
        },
      }),
    ],
  });
}

const readyResult = {
  kind: 'ready',
  source: 'direct',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  title: '林若悠 character lore excerpt - Daoyuan WIKI',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB',
  version: 'v49',
  character: { name: '林若悠' },
  shareLanding: {
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: 'A+B',
  },
} as ReadyShareLanding;

describe('/share page', () => {
  beforeEach(() => {
    mockResolveCachedDirectShareLanding.mockReset();
    pushMock.mockClear();
    notFoundMock.mockClear();
    window.history.replaceState({}, '', '/share');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opts the share landing page into request-time rendering', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(revalidate).toBe(0);
  });

  it.each([
    ['en', '林若悠 character lore excerpt - Daoyuan WIKI'],
    ['zh', '林若悠 的角色设定片段 - Daoyuan WIKI'],
  ])('generates %s direct-share metadata while preserving authored content', async (locale, title) => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2', message: 'A+B' }),
    });

    expect(metadata).toMatchObject({
      title,
      description: readyResult.description,
      alternates: {
        canonical: '/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB',
      },
      openGraph: {
        type: 'website',
        url: '/share?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB',
        siteName: "Daoyuan WIKI",
        title,
        description: readyResult.description,
        images: [
          {
            url: readyResult.ogImagePath,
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
        images: [readyResult.ogImagePath],
      },
    });
    expect(mockResolveCachedDirectShareLanding).toHaveBeenCalledWith('name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB');
  });

  it('renders ready direct shares as the background gallery without client navigation', async () => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce(readyResult);

    renderSharePage(await SharePage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'v49', rev: '2', message: 'A+B' }),
    }));

    await screen.findByText("Daoyuan character catalog");
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/share');
  });

  it.each([
    ['en', 'This share link has expired'],
    ['zh', '这个分享链接已过期'],
  ] as const)('renders a %s expired-share toast without opening a modal', async (locale, toast) => {
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      toastMessage: 'This share link has expired',
      title: '分享已过期 - 《道渊》WIKI',
      description: 'This share link has expired. Visit the Daoyuan WIKI home page.',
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
    mockResolveCachedDirectShareLanding.mockResolvedValueOnce({
      kind: 'invalid',
      reason: 'invalid-version',
    } satisfies ShareLandingResult);

    await expect(SharePage({
      params: Promise.resolve({ locale: 'en' }),
      searchParams: Promise.resolve({ name: '林若悠', version: 'latest' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
