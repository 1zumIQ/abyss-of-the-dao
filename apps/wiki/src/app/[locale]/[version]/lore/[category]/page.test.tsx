import { translate } from '@daoyuan/i18n/core';
import { formatWikiTitle } from '@/platform/publishing/metadata';
import { messages as routeCopy } from '@/app/composition/route-messages';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import LoreCategoryRoutePage, { generateMetadata } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));

// An async server component, which the client renderer cannot resolve; PageSources.test.tsx covers it.
vi.mock('@/app/composition/PageSources', () => ({ PageSources: () => null }));
vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

describe('lore category route', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
  });


  it('renders a category page with entry summaries', async () => {
    render(await LoreCategoryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系' }) }));

    expect(screen.getByRole('heading', { name: '境界体系', level: 1 })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '境界' }).some((link) => (
      link.getAttribute('href') === '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C'
    ))).toBe(true);
    expect(screen.getAllByText(/核心规则/).length).toBeGreaterThan(0);
  });

  it('returns not found for non-canonical categories', async () => {
    await expect(
      LoreCategoryRoutePage({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '不存在分类' }) }),
    ).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates category metadata', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ locale: 'en', version: 'v51', category: '境界体系' }) });

    expect(metadata.title).toBe(formatWikiTitle('境界体系', '5.1'));
    expect(metadata.description).toBe(translate(routeCopy, 'en', 'loreCategoryDescription', { p0: '5.1', p1: '境界体系', p2: 25 }));
    expect(metadata.alternates?.canonical).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
    expect(metadata.openGraph?.title).toBe(formatWikiTitle('境界体系'));
    expect(metadata.openGraph?.url).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
  });
});
