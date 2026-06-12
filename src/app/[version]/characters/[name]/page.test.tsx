import { render, screen } from '@testing-library/react';
import { metadata } from '../../../layout';
import CharacterPage, { generateMetadata, generateStaticParams } from './page';

const redirectMock = jest.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
});

const notFoundMock = jest.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
});

jest.mock('next/navigation', () => ({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
}));

describe('character detail route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  it('generates static params for canonical and alias character names', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });

  it('renders a canonical character detail page', async () => {
    render(await CharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    expect(screen.getByRole('heading', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByText('5.1')).toBeInTheDocument();
  });

  it('redirects aliases to canonical character URLs', async () => {
    await expect(CharacterPage({ params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }) })).rejects.toThrow(
      'NEXT_REDIRECT:/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
  });

  it('returns not found for invalid versions or missing characters', async () => {
    await expect(CharacterPage({ params: Promise.resolve({ version: 'latest', name: '林若悠' }) })).rejects.toThrow('NEXT_NOT_FOUND');
    await expect(CharacterPage({ params: Promise.resolve({ version: 'v51', name: '不存在的人物' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for canonical character pages', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) });

    expect(metadata.title).toBe('林若悠 - 5.1 - 《道渊》人物小全');
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      {
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        width: 1200,
        height: 630,
        alt: '林若悠 - 《道渊》人物小全',
      },
    ]);
  });

  it('defines a metadata base for resolving relative social URLs', () => {
    expect(metadata.metadataBase).toEqual(new URL('https://daoyuan.vercel.app'));
  });
});
