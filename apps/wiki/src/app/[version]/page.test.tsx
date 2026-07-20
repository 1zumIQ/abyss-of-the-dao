import { beforeEach, describe, expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, screen } from '@testing-library/react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { ModalInteractionProvider } from '@/modules/catalog/modal/client';
import { GalleryClientProvider } from '@/modules/catalog/gallery/client';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { VersionGallery } from '@/app/composition/VersionGallery';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';
import RootPage from '../page';
import VersionPage, { dynamicParams, generateStaticParams } from './(gallery)/page';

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

vi.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

describe('version app routes', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
    mockCookiesGet.mockReset();
  });

  it('redirects the root route to the default concrete version', async () => {
    await expectRootRedirect(undefined, '/v52?fromHome=true');
  });

  it('redirects to the preferred version from cookie when present', async () => {
    mockCookiesGet.mockReturnValue({ value: 'v49' });
    await expectRootRedirect(undefined, '/v49');
  });

  it('redirects root share queries to the default gallery version', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'v49', message: 'A+B' }) },
      '/v52?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&message=A%2BB&fromHome=true',
    );
  });

  it('falls back to the default version when root query version is invalid', async () => {
    await expectRootRedirect(
      { searchParams: Promise.resolve({ name: '林若悠', version: 'latest' }) },
      '/v52?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=latest&fromHome=true',
    );
  });

  it('generates static params for concrete versions only', () => {
    expect(generateStaticParams()).toEqual([
      { version: 'v49' },
      { version: 'v50' },
      { version: 'v51' },
      { version: 'v52' },
    ]);
    expect(dynamicParams).toBe(false);
  });

  it('renders the version gallery from server data', async () => {
    render(
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion="v51">
          <ModalInteractionProvider>
            <GalleryClientProvider dependencies={{
              openSettings: vi.fn(),
              consumePendingModalTarget: () => undefined,
              resolveFortuneIndexPath: fortuneIndexPath,
              resolveLoreIndexPath: loreIndexPath,
            }}>
              {await VersionGallery({ version: 'v51' })}
            </GalleryClientProvider>
          </ModalInteractionProvider>
        </UserPreferencesProvider>
      </NuqsAdapter>,
    );

    expect(await screen.findByText('《道渊》人物小全')).toBeInTheDocument();
    expect(screen.getByText('146/146 位')).toBeInTheDocument();
    expect((await screen.findAllByTestId(/^character-card-/)).length).toBeGreaterThan(0);
  });

  it('keeps version pages on a streaming gallery boundary', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/app/[version]/(gallery)/page.tsx'), 'utf8');
    const pageBody = source.slice(source.indexOf('export default async function VersionPage'));

    expect(source).toContain("import { Suspense } from 'react';");
    expect(source).toContain("import { VersionGallery } from '@/app/composition/VersionGallery';");
    expect(source).toContain("import { GalleryLoadingState } from '@/modules/catalog/gallery/ui';");
    expect(source).not.toContain('export async function VersionGallery');
    expect(pageBody).toContain('<Suspense fallback={<GalleryLoadingState />}>');
    expect(pageBody).toContain('<VersionGallery version={version} />');
  });

  it('returns not found for invalid versions', async () => {
    await expect(VersionPage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    expect(notFoundMock).toHaveBeenCalled();
  });
});
