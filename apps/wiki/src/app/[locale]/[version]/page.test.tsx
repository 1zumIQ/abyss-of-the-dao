import { translate } from '@daoyuan/i18n/core';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as routeCopy } from '@/app/composition/route-messages';
import { messages as galleryCopy } from '@/features/gallery/gallery-client-messages';
import { beforeEach, describe, expect, it, vi } from 'vitest';
vi.mock('next/cache', () => import('vinext/shims/cache'));
import { provider } from '@/tooling/testing/render-with-providers';
import { screen } from '@testing-library/react';
import { ModalInteractionProvider } from '@/features/modal/navigation/ModalInteractionProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { renderWithProviders } from '@/tooling/testing/render-with-providers';
import { TestNotificationProvider } from '@daoyuan/notifications/testing/notification-owner';
import {
  DEFAULT_VERSION_KEY,
  PUBLISHED_VERSION_KEYS,
} from '@daoyuan/content/versioning';
import RootPage from '../page';
import VersionPage, {
  generateMetadata,
  generateStaticParams,
} from '@/app/[locale]/(route-modal)/[version]/(gallery)/page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

type RootPageProps = {
  searchParams?: Promise<Record<string, string | string[] | undefined>>;
};

const mockCookiesGet = vi.hoisted(() => vi.fn());

vi.mock('next/headers', () => ({
  cookies: async () => ({
    get: mockCookiesGet,
  }),
}));

const rootPage = RootPage as (props?: RootPageProps) => unknown;

async function expectRootRedirect(props: RootPageProps | undefined, path: string) {
  await expect(Promise.resolve().then(() => rootPage(props))).rejects.toThrow(`NEXT_REDIRECT:${path}`);
  expect(redirectMock).toHaveBeenCalledWith(path);
}

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: vi.fn() }),
}));

describe('version app routes', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    mockCookiesGet.mockReset();
  });

  it('redirects the root route to the default concrete version', async () => {
    await expectRootRedirect(undefined, `/${DEFAULT_VERSION_KEY}?fromHome=true`);
  });

  it('redirects to the preferred version from cookie when present', async () => {
    mockCookiesGet.mockReturnValue({ value: 'v49' });
    await expectRootRedirect(undefined, '/v49');
  });

  it('redirects root share queries to the default gallery version', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'v49', message: 'A+B' }) },
      `/${DEFAULT_VERSION_KEY}?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB&fromHome=true`,
    );
  });

  it('falls back to the default version when root query version is invalid', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'latest' }) },
      `/${DEFAULT_VERSION_KEY}?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=latest&fromHome=true`,
    );
  });

  it('generates static params for concrete versions only', () => {
    expect(generateStaticParams()).toEqual(
      PUBLISHED_VERSION_KEYS.map((version) => ({ version })),
    );
  });

  it('renders the version gallery from server data', async () => {
    // These pages read no configured Applause store, so each render notes the missing rankings.
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    renderWithProviders(
      await VersionGallery({ version: 'v51' }),
      {
        providers: [
          provider(TestNotificationProvider),
          provider(UserPreferencesProvider, { initialVersion: 'v51' }),
          provider(ModalInteractionProvider),
        ],
      },
    );

    expect(await screen.findByText(galleryCopy.en.daoyuanCharacterCatalog)).toBeInTheDocument();
    expect((await screen.findAllByTestId(/^character-card-/)).length).toBeGreaterThan(0);
  });

  it.each([
    ['en', '/v51'],
    ['zh', '/zh/v51'],
  ])('names the %s version gallery address canonical with both languages as alternates', async (locale, canonical) => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale, version: 'v51' }) });

    expect(metadata.alternates).toEqual({
      canonical,
      languages: { en: '/v51', zh: '/zh/v51', 'x-default': '/v51' },
      types: { 'text/markdown': expect.stringMatching(/\/md\/v51$/u) },
    });
    expect(metadata.openGraph).toMatchObject({ url: canonical });
  });

  it.each([
    'en' as const, 'zh' as const,
  ])('tells the %s gallery of one edition from another edition and language', async (locale) => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale, version: 'v51' }) });

    expect(metadata.title).toBe(formatWikiTitle(galleryCopy[locale].characterCatalog, '5.1'));
    expect(metadata.description).toBe(translate(routeCopy, locale, 'galleryDescription', { p0: '5.1' }));
    expect(metadata.openGraph).toMatchObject({ title: metadata.title, description: metadata.description });
  });

  it('returns not found for invalid versions', async () => {
    await expect(VersionPage({ params: Promise.resolve({ locale: 'en', version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });
});
