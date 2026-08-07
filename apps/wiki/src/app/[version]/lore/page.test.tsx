import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LorePage, { generateMetadata, generateStaticParams } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const loreIndexRouteContentMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@/app/composition/lore/LoreIndexRouteContent', () => ({
  LoreIndexRouteContent: (props: { version: string }) => (
    loreIndexRouteContentMock(props)
  ),
}));

describe('lore index route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    loreIndexRouteContentMock.mockReset();
    loreIndexRouteContentMock.mockImplementation(({ version }) => (
      <article>
        <h1>设定集</h1>
        <a href={`/${version}/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB`}>
          境界体系
        </a>
      </article>
    ));
  });

  it('generates static params for concrete versions', () => {
    expect(generateStaticParams()).toContainEqual({ version: 'v51' });
  });

  it('renders the lore index page with category links', async () => {
    render(await LorePage({ params: Promise.resolve({ version: 'v51' }) }));

    expect(screen.getByRole('heading', { name: '设定集', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: '境界体系' })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB',
    );
  });

  it('streams the catalog skeleton while the index data is pending', async () => {
    loreIndexRouteContentMock.mockImplementation(() => {
      throw new Promise<never>(() => {});
    });

    const { container } = render(await LorePage({
      params: Promise.resolve({ version: 'v51' }),
    }));

    expect(container.querySelector('.c-lore-page__shell')).toHaveClass(
      'c-catalog-loading__shell',
    );
    expect(screen.getByRole('status')).toHaveTextContent('正在展开设定集');
  });

  it('returns not found for invalid versions', async () => {
    await expect(LorePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the lore index', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51' }) });

    expect(metadata.title).toBe('设定集 - 5.1 - 《道渊》WIKI');
    expect(metadata.alternates?.canonical).toBe('/v51/lore');
    expect(metadata.openGraph?.url).toBe('/v51/lore');
  });
});
