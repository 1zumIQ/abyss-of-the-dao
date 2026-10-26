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
import ShareIdPage, { dynamic, generateMetadata, revalidate } from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/modules/catalog/sharing/server';

const mockResolveCachedShortShareLanding = vi.hoisted(() => vi.fn());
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
    resolveCachedShortShareLanding: (...args: unknown[]) => mockResolveCachedShortShareLanding(...args),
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
  source: 'short',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  title: '林若悠 character lore excerpt - Daoyuan WIKI',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?share=frag123xyz',
  version: 'v49',
  shareId: 'frag123xyz',
  character: { name: '林若悠' },
  shareLanding: {
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: '这段很关键',
    fragment: '功法/能力：空明幻体',
  },
} as ReadyShareLanding;

describe('/share/[id] page', () => {
  beforeEach(() => {
    mockResolveCachedShortShareLanding.mockReset();
    pushMock.mockClear();
    notFoundMock.mockClear();
    window.history.replaceState({}, '', '/share/frag123xyz');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opts the short share landing page into request-time rendering', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(revalidate).toBe(0);
  });

  it.each([
    ['en', '林若悠 character lore excerpt - Daoyuan WIKI'],
    ['zh', '林若悠 的角色设定片段 - Daoyuan WIKI'],
  ])('generates %s short-share metadata without exposing stored message or fragment text', async (locale, title) => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale, id: 'frag123xyz' }),
    });

    expect(metadata).toMatchObject({
      title,
      description: readyResult.description,
      alternates: {
        canonical: '/share/frag123xyz',
      },
      openGraph: {
        type: 'website',
        url: '/share/frag123xyz',
        siteName: "Daoyuan WIKI",
        title,
        description: readyResult.description,
        images: [
          {
            url: '/api/og?share=frag123xyz',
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
        images: ['/api/og?share=frag123xyz'],
      },
    });
    expect(JSON.stringify(metadata)).not.toContain('这段很关键');
    expect(JSON.stringify(metadata)).not.toContain('功法/能力');
  });

  it('renders ready short shares as the background gallery without client navigation', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    renderSharePage(await ShareIdPage({
      params: Promise.resolve({ locale: 'en', id: 'frag123xyz' }),
    }));

    await screen.findByText("Daoyuan character catalog");
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/share/frag123xyz');
    expect(window.location.href).not.toContain('fragment=');
    expect(window.location.href).not.toContain('message=');
  });

  it.each([
    ['en', 'Share expired', 'This share link has expired'],
    ['zh', '分享已过期', '这个分享链接已过期'],
  ] as const)('renders %s metadata and toast when the short link is gone', async (locale, title, toast) => {
    mockResolveCachedShortShareLanding.mockResolvedValue({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      toastMessage: 'This share link has expired',
      title: '分享已过期 - 《道渊》WIKI',
      description: 'This share link has expired. Visit the Daoyuan WIKI home page.',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const props = { params: Promise.resolve({ locale, id: 'expired1' }) };
    const metadata = await generateMetadata(props);
    expect(metadata.title).toContain(title);
    expect(metadata.description).toContain(toast);
    expect(metadata.openGraph).toMatchObject({
      title: metadata.title,
      description: metadata.description,
      url: '/share/expired1',
      images: [expect.objectContaining({ url: '/api/og?expired=1' })],
    });
    expect(metadata.twitter).toMatchObject({
      title: metadata.title,
      description: metadata.description,
    });

    renderSharePage(await ShareIdPage(props), locale);

    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();
    expect(await screen.findByRole('alert')).toHaveTextContent(toast);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('uses notFound for invalid short share ids', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce({
      kind: 'invalid',
      reason: 'share-id-required',
    } satisfies ShareLandingResult);

    await expect(ShareIdPage({
      params: Promise.resolve({ locale: 'en', id: 'bad!' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
