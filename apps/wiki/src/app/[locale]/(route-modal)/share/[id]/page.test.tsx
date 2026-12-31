import { translate } from '@daoyuan/i18n/core';
import { WIKI_SITE_NAME } from '@/platform/publishing/metadata';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as galleryCopy } from '@/features/gallery/gallery-client-messages';
import { sharePageMessages } from '../share-page';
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
import { workshopLore } from '@/shared/testing/workshop-datasets';
import ShareIdPage, { dynamic, generateMetadata, revalidate } from './page';
import type { ReadyShareLanding, ShareLandingResult } from '@/platform/sharing/landing';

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

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: vi.fn() }),
}));

vi.mock('@/platform/sharing/landing', async () => {
  const actual = await vi.importActual<typeof import('@/platform/sharing/landing')>(
    '@/platform/sharing/landing',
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
    ],
  });
}

const readyResult = {
  kind: 'ready',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  description: '玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。',
  ogImagePath: '/api/og?share=frag123xyz',
  shareLanding: {
    kind: 'character',
    name: '林若悠',
    version: 'v49',
    rev: 2,
    message: '这段很关键',
    fragment: '功法/能力：空明幻体',
  },
} satisfies ReadyShareLanding;

const skySect = workshopLore({ index: 2, title: 'Sky Sect', category: 'Factions', summary: 'A sect above the clouds.', body: 'The sect floats.' });
const entryResult = {
  kind: 'entry',
  backgroundVersion: 'v51',
  modalClosePath: '/v51',
  ogImagePath: '/api/og?share=entry12345',
  shareLanding: { kind: 'wiki-entry', entryKind: 'lore', entryId: skySect.id, message: 'Look here' },
  entry: { document: skySect },
} as unknown as ShareLandingResult;

describe('/share/[id] page', () => {
  beforeEach(() => {
    mockResolveCachedShortShareLanding.mockReset();
    pushMock.mockClear();
    window.history.replaceState({}, '', '/share/frag123xyz');
    window.localStorage.clear();
    window.sessionStorage.clear();
  });

  it('opts the short share landing page into request-time rendering', () => {
    expect(dynamic).toBe('force-dynamic');
    expect(revalidate).toBe(0);
  });

  it.each([
    ['en', formatWikiTitle(translate(sharePageMessages, 'en', 'characterLoreExcerpt', { name: '林若悠' })), '/share/frag123xyz', 'en_US', 'zh_CN'],
    ['zh', formatWikiTitle(translate(sharePageMessages, 'zh', 'characterLoreExcerpt', { name: '林若悠' })), '/zh/share/frag123xyz', 'zh_CN', 'en_US'],
  ])('generates %s short-share metadata without exposing stored message or fragment text', async (
    locale,
    title,
    pageUrl,
    ogLocale,
    alternateOgLocale,
  ) => {
    const ogImageUrl = `/api/og?share=frag123xyz&lang=${locale}`;
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    const metadata = await generateMetadata({
      params: Promise.resolve({ locale, id: 'frag123xyz' }),
    });

    expect(metadata).toMatchObject({
      title,
      description: readyResult.description,
      alternates: {
        canonical: pageUrl,
        languages: {
          en: '/share/frag123xyz',
          zh: '/zh/share/frag123xyz',
          'x-default': '/share/frag123xyz',
        },
      },
      openGraph: {
        type: 'website',
        url: pageUrl,
        locale: ogLocale,
        alternateLocale: [alternateOgLocale],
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
    expect(JSON.stringify(metadata)).not.toContain('这段很关键');
    expect(JSON.stringify(metadata)).not.toContain('功法/能力');
  });

  it('previews a shared Workshop entry unindexed, without its sharer\'s message', async () => {
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(entryResult);

    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'zh', id: 'entry12345' }) });

    expect(metadata).toMatchObject({
      title: formatWikiTitle('Sky Sect'),
      description: 'A sect above the clouds.',
      robots: { index: false },
      openGraph: { images: [{ url: '/api/og?share=entry12345&lang=zh' }] },
    });
    expect(JSON.stringify(metadata)).not.toContain('Look here');
  });

  it('renders ready short shares as the background gallery without client navigation', async () => {
    // These pages read no configured Applause store, so each render notes the missing rankings.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    mockResolveCachedShortShareLanding.mockResolvedValueOnce(readyResult);

    renderSharePage(await ShareIdPage({
      params: Promise.resolve({ locale: 'en', id: 'frag123xyz' }),
    }));

    await screen.findByText(galleryCopy.en.daoyuanCharacterCatalog);
    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/share/frag123xyz');
    expect(window.location.href).not.toContain('fragment=');
    expect(window.location.href).not.toContain('message=');
  });

  it.each([
    ['en', 'Share expired', 'This link has expired', 'Share link expired'],
    ['zh', '分享已过期', '链接已过期', '分享链接已过期'],
  ] as const)('renders %s metadata and toast when the short link is gone', async (locale, title, description, toast) => {
    mockResolveCachedShortShareLanding.mockResolvedValue({
      kind: 'expired',
      backgroundVersion: 'v51',
      modalClosePath: '/v51',
      ogImagePath: '/api/og?expired=1',
    } satisfies ShareLandingResult);

    const props = { params: Promise.resolve({ locale, id: 'expired1' }) };
    const metadata = await generateMetadata(props);
    expect(metadata.title).toContain(title);
    expect(metadata.description).toContain(description);
    expect(metadata.openGraph).toMatchObject({
      title: metadata.title,
      description: metadata.description,
      url: locale === 'zh' ? '/zh/share/expired1' : '/share/expired1',
      images: [expect.objectContaining({ url: `/api/og?expired=1&lang=${locale}` })],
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
    mockResolveCachedShortShareLanding.mockResolvedValueOnce({ kind: 'invalid' } satisfies ShareLandingResult);

    await expect(ShareIdPage({
      params: Promise.resolve({ locale: 'en', id: 'bad!' }),
    })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
