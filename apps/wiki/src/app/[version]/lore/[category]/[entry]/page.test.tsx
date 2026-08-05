import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LoreEntryRoutePage, { generateMetadata, generateStaticParams } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

describe('lore entry route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('generates static params for canonical lore entries', async () => {
    await expect(generateStaticParams()).resolves.toContainEqual({
      version: 'v51',
      category: '境界体系',
      entry: '10-境界',
    });
  });

  it('renders a canonical lore entry page with neighboring entry navigation', async () => {
    const { container } = render(await LoreEntryRoutePage({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) }));

    expect(screen.getByRole('heading', { name: '境界', level: 1 })).toBeInTheDocument();
    expect(Array.from(container.querySelectorAll('.c-lore-info-grid dt')).map((node) => node.textContent)).toEqual([
      '词条 ID',
      '关键词',
    ]);
    expect(screen.getByText('词条 ID')).toBeInTheDocument();
    expect(screen.getByText('#10')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /下一条\s*神识/u })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/14-%E7%A5%9E%E8%AF%86',
    );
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
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) });

    expect(metadata.title).toBe('境界 - 境界体系 - 5.1 - 《道渊》WIKI');
    expect(metadata.description).toBe('修士修为阶位，分凡境与仙境，直接影响实力差距判断。');
    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(metadata.alternates?.types).toEqual({
      'text/markdown': 'https://test-daoyuan.vercel.app/md/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
    });
    expect(metadata.openGraph?.title).toBe('境界 - 《道渊》WIKI');
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('omits the Markdown alternate while preserving canonical HTML metadata when disabled', async () => {
    vi.stubEnv('NEXT_PUBLIC_SITE_URL', 'https://test-daoyuan.vercel.app');
    vi.stubEnv('DAOYUAN_ENABLE_AGENT_FRIENDLY', 'false');

    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v51', category: '境界体系', entry: '10-境界' }) });

    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(metadata.alternates?.types).toBeUndefined();
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('uses a structured description when a non-indexed lore entry has no LLM summary', async () => {
    const metadata = await generateMetadata({
      params: Promise.resolve({
        version: 'v52',
        category: '境界体系',
        entry: '138-仙界飞升',
      }),
    });

    expect(metadata.description).toBe(
      '《道渊》5.2 版本「仙界飞升」设定词条，归属于境界体系。',
    );
  });
});
