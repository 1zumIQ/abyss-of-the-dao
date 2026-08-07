import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import FortunePage, { generateMetadata, generateStaticParams } from './page';

const notFoundMock = vi.hoisted(() => vi.fn(() => {
  throw new Error('NEXT_NOT_FOUND');
}));
const getFortuneSummaryDataMock = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  notFound: () => notFoundMock(),
}); });

vi.mock('@/modules/catalog/fortune/query', () => ({
  getFortuneSummaryData: getFortuneSummaryDataMock,
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

describe('fortune route page', () => {
  beforeEach(() => {
    notFoundMock.mockClear();
    getFortuneSummaryDataMock.mockResolvedValue({
      sourceVersion: 'v52',
      generatedAt: '2026-07-27T00:00:00.000Z',
      stats: {
        fortuneCount: 1,
        byCategory: {
          true: 1,
          restricted: 0,
          female: 0,
          neutral: 0,
          male: 0,
          heavy: 0,
          'heavy-female': 0,
        },
      },
      categories: [{ id: 'true', label: '真气运', count: 1 }],
      fortunes: [{
        id: 1,
        category: 'true',
        categoryLabel: '真气运',
        name: '机缘',
      }],
    });
  });

  it('generates static params for concrete versions', () => {
    expect(generateStaticParams()).toContainEqual({ version: 'v52' });
  });

  it('renders server-provided fortune data on the first render', async () => {
    const page = await FortunePage({ params: Promise.resolve({ version: 'v52' }) });
    const { container } = render(
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        {page}
      </MobileShell>,
    );

    expect(screen.getByRole('main', { name: '气运库' })).toHaveClass('c-character-detail');
    expect(container.querySelector('.c-fortune-page__shell')).toHaveClass('c-character-detail__shell');
    expect(container.querySelector('.c-fortune-directory')).toBeInTheDocument();
    expect(container.querySelector('.c-fortune-page__reader')).toHaveClass('c-character-detail__reader-panel');
    expect(screen.getByRole('button', { name: '搜索气运' })).toBeInTheDocument();
    expect(screen.queryByText('正在整理气运库')).not.toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: '气运筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    expect(await screen.findByText('当前显示 1 / 1 条气运')).toBeInTheDocument();
  });

  it('returns not found for invalid versions', async () => {
    await expect(FortunePage({ params: Promise.resolve({ version: 'latest' }) })).rejects.toThrow('NEXT_NOT_FOUND');
  });

  it('generates metadata for the fortune gallery', async () => {
    const metadata = await generateMetadata({ params: Promise.resolve({ version: 'v52' }) });

    expect(metadata.title).toBe('气运库 - 5.2 - 《道渊》WIKI');
    expect(metadata.alternates?.canonical).toBe('/v52/fortunes');
    expect(metadata.openGraph?.url).toBe('/v52/fortunes');
  });
});
