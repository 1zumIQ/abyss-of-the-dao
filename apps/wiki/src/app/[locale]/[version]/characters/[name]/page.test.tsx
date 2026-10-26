import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import CharacterPage, { generateMetadata, generateStaticParams } from './page';

const redirectMock = vi.hoisted(() => vi.fn((path: string) => {
  throw new Error(`NEXT_REDIRECT:${path}`);
}));

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  redirect: (path: string) => redirectMock(path),
  notFound: () => notFoundMock(),
  useParams: vi.fn(() => ({})),
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  usePathname: vi.fn(() => window.location.pathname),
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

describe('character detail route', () => {
  beforeEach(() => {
    redirectMock.mockClear();
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('generates static params for canonical character names only', async () => {
    const params = await generateStaticParams();

    expect(params).toContainEqual({ version: 'v51', name: '林若悠' });
    expect(params).not.toContainEqual({ version: 'v51', name: '玉灵宫圣女' });
  });

  it('renders a canonical character route as a standalone detail page', async () => {
    render(await CharacterPage({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) }));

    expect(await screen.findByRole('heading', { name: '林若悠', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: "Detail version" })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '顾长枫' })).toHaveAttribute(
      'href',
      '/v51/characters/%E9%A1%BE%E9%95%BF%E6%9E%AB',
    );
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
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) });

    expect(metadata.title).toBe('林若悠 - 5.1 - Daoyuan WIKI');
    expect(metadata.description).toBe('玉灵宫圣女，空明幻体令她虚实难测，迷糊又常迷路。');
    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      {
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        width: 1200,
        height: 630,
        alt: '林若悠 - Daoyuan WIKI',
      },
    ]);
    expect(metadata.openGraph?.description).toBe(metadata.description);
    expect(metadata.twitter?.description).toBe(metadata.description);
  });

  it('omits the Markdown alternate while preserving canonical HTML metadata when disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '林若悠' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toBeUndefined();
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
  });

  it('canonicalizes alias metadata URLs without exposing alias paths', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', name: '玉灵宫圣女' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    });
    expect(metadata.openGraph?.url).toBe('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(metadata.openGraph?.images).toEqual([
      expect.objectContaining({
        url: '/api/og?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v51',
        alt: '林若悠 - Daoyuan WIKI',
      }),
    ]);
  });
});
