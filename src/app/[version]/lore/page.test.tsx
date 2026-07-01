import { render, screen } from '@testing-library/react';
import LorePage, { generateMetadata, generateStaticParams } from './page';

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  notFound: () => notFoundMock(),
}));

describe('lore index route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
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
    expect(screen.getByRole('link', { name: '人物列表' })).toHaveAttribute('href', '/v51');
  });

  it('returns not found for invalid versions', async () => {
    await expect(LorePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the lore index', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51' }) });

    expect(metadata.title).toBe('设定集 - 5.1 - 《道渊》人物小全');
    expect(metadata.alternates?.canonical).toBe('/v51/lore');
    expect(metadata.openGraph?.url).toBe('/v51/lore');
  });
});
