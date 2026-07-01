import { render, screen } from '@testing-library/react';
import LoreEntryRoutePage, { generateMetadata, generateStaticParams } from './page';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('lore entry route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  it('generates static params for canonical lore entries', async () => {
    await expect(generateStaticParams()).resolves.toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
  });

  it('renders a canonical lore entry page with directory and neighboring entry navigation', async () => {
    const { container } = render(await LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) }));

    expect(screen.getByRole('heading', { name: '境界', level: 1 })).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('.c-lore-info-grid dt')).map((node) => node.textContent)).toEqual([
      '词条 ID',
      '关键词',
    ]);
    expect(screen.getByText('词条 ID')).toBeInTheDocument();
    expect(screen.getByText('#10')).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '灵根' }).some((link) => (
      link.getAttribute('href') === '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/18-%E7%81%B5%E6%A0%B9'
    ))).toBe(true);
  });

  it('links lore terms in lore markdown to ordinary detail pages', async () => {
    render(await LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) }));

    expect(screen.getAllByRole('link', { name: '炼气期' }).some((link) => (
      link.getAttribute('href') === '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F'
    ))).toBe(true);
  });

  it('links character names in lore markdown to ordinary character detail pages', async () => {
    render(await LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '宗门体系', entry: '5-仙界关键人物' }) }));

    expect(screen.getByRole('link', { name: '林若悠' })).toHaveAttribute(
      'href',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
  });

  it('returns not found for non-canonical category or entry slugs', async () => {
    await expect(
      LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '势力', entry: '10-境界' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(
      LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-随便写' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for canonical lore entries', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) });

    expect(metadata.title).toBe('境界 - 境界体系 - 5.1 - 《道渊》人物小全');
    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });
});
