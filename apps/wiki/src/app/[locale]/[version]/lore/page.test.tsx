import { formatWikiTitle } from '@/platform/publishing/metadata';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LorePage, { generateMetadata } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const loreIndexRouteContentMock = vi.hoisted(() => vi.fn());

// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@/app/composition/lore/LoreCatalogContent', () => ({
  LoreCatalogContent: (props: { version: string }) => (
    loreIndexRouteContentMock(props)
  ),
}));

describe('lore index route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    loreIndexRouteContentMock.mockReset();
    loreIndexRouteContentMock.mockImplementation(({ version }) => (
      <article>
        <h1>Lore</h1>
        <a href={`/${version}/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB`}>
          境界体系
        </a>
      </article>
    ));
  });


  it('renders the lore index page with category links', async () => {
    render(await LorePage({ params: Promise.resolve({ locale: 'en', version: 'v51' }) }));

    expect(screen.getByRole('heading', { name: "Lore", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '境界体系' })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
    );
  });

  it('shows the catalog loading status while the index data is pending', async () => {
    loreIndexRouteContentMock.mockImplementation(() => {
      throw new Promise<never>(() => {});
    });

    render(await LorePage({
      params: Promise.resolve({ locale: 'en', version: 'v51' }),
    }));

    expect(screen.getByRole('status')).toHaveTextContent("Loading lore");
  });

  it('returns not found for invalid versions', async () => {
    await expect(LorePage({ params: Promise.resolve({ locale: 'en', version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it.each([
    { locale: 'en', title: 'Lore', description: 'Worlds, factions', canonical: '/v51/lore' },
    { locale: 'zh', title: '设定集', description: '世界观', canonical: '/zh/v51/lore' },
  ])('generates $locale metadata for the lore index at its language address', async ({ locale, title, description, canonical }) => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale, version: 'v51' }) });

    expect(metadata.title).toBe(formatWikiTitle(title, '5.1'));
    expect(metadata.description).toContain(description);
    expect(metadata.alternates?.canonical).toBe(canonical);
    expect(metadata.alternates?.languages).toEqual({ en: '/v51/lore', zh: '/zh/v51/lore', 'x-default': '/v51/lore' });
    expect(metadata.openGraph?.url).toBe(canonical);
  });
});
