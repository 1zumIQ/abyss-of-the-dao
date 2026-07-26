import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import type { DatasetFortuneIndex } from '@daoyuan/catalog-data/artifacts';
import type { FortuneRecord } from '@daoyuan/catalog/fortune/domain';
import { buildSearchText, filterBySearchText, normalizeSearchQuery } from '@daoyuan/catalog/search';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { FortuneDirectory } from './FortuneDirectory';
import { FortuneGallery } from './FortuneGallery';
import { FortunePageProvider } from './FortunePageProvider';

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

const mockSampleData: DatasetFortuneIndex = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-03T00:00:00.000Z',
  stats: {
    fortuneCount: 3,
    byCategory: {
      true: 1,
      restricted: 1,
      female: 1,
      neutral: 0,
      male: 0,
      heavy: 0,
      'heavy-female': 0,
    },
  },
  categories: [
    { id: 'true', label: '真气运', count: 1 },
    { id: 'restricted', label: '普通气运', count: 1 },
    { id: 'female', label: '女性向', count: 1 },
  ],
  fortunes: [
    {
      id: 1,
      category: 'true',
      categoryLabel: '真气运',
      sourcePool: 'trueFortunePresets',
      name: '机缘',
      description: '更容易撞见高阶机缘。',
    },
    {
      id: 2,
      category: 'restricted',
      categoryLabel: '普通气运',
      sourcePool: 'restrictedFortunePresets',
      name: '稳扎稳打',
      description: '修行速度稳定。',
    },
    {
      id: 3,
      category: 'female',
      categoryLabel: '女性向',
      sourcePool: 'femaleEroPresets',
      name: '桃花照命',
      description: '社交剧情更易展开。',
    },
  ],
};

const searchFortunes = (fortunes: readonly FortuneRecord[], query: string) => filterBySearchText(
  fortunes,
  normalizeSearchQuery(query),
  (fortune) => buildSearchText([fortune.name, fortune.description, fortune.categoryLabel]),
);

async function renderFortunePage() {
  const result = render(
    <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
      <FortunePageProvider version="v52" initialData={mockSampleData}>
        <FortuneDirectory />
        <FortuneGallery searchFortunes={searchFortunes} />
      </FortunePageProvider>
    </MobileShell>,
  );
  await waitFor(() => {
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
  });
  return result;
}

describe('FortuneGallery', () => {
  it('renders server-provided data in the initial HTML', () => {
    const markup = renderToStaticMarkup(
      <FortunePageProvider version="v52" initialData={mockSampleData}>
        <FortuneGallery searchFortunes={searchFortunes} />
      </FortunePageProvider>,
    );

    expect(markup).toContain('机缘');
    expect(markup).not.toContain('aria-busy="true"');
  });

  it('renders a searchable fortune grid with category headers', async () => {
    await renderFortunePage();

    expect(screen.getAllByRole('searchbox', { name: '搜索气运' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /全部\s*3/u })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '真气运' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();

    const searchBoxes = screen.getAllByRole('searchbox', { name: '搜索气运' });
    fireEvent.change(searchBoxes[0], { target: { value: '稳定' } });

    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: '气运筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    expect(await screen.findByText('当前显示 1 / 3 条气运')).toBeInTheDocument();
  });

  it('filters by category via the sidebar directory', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: /女性向\s*1/u }));

    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: '真气运' })).not.toBeInTheDocument();
  });

  it('resets the filter by clicking the all entry', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: /女性向\s*1/u }));
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /全部\s*3/u }));

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
  });

  it('shows fortune details in the bottom panel when an item is clicked', async () => {
    await renderFortunePage();

    expect(screen.getByText('选择或悬停气运条目查看详情')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(screen.getByRole('heading', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByText('更容易撞见高阶机缘。')).toBeInTheDocument();
    const detailPanel = screen.getByLabelText('气运详情');
    expect(detailPanel).toHaveTextContent('真气运');
    expect(detailPanel).toHaveTextContent('#1');
  });

  it('updates the detail panel when hovering a different item', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));
    expect(screen.getByText('更容易撞见高阶机缘。')).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByRole('button', { name: '稳扎稳打' }));

    expect(screen.getByText('修行速度稳定。')).toBeInTheDocument();
    expect(screen.queryByText('更容易撞见高阶机缘。')).not.toBeInTheDocument();
  });

  it('exposes mobile search and filter through the shell chrome', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: '搜索气运' }));
    expect(screen.getAllByRole('searchbox', { name: '搜索气运' }).length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: '取消' }));

    fireEvent.pointerDown(screen.getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    const filterActions = screen.getByRole('group', { name: '气运筛选操作' });
    expect(within(filterActions).getByRole('button', { name: '重置筛选' })).toBeInTheDocument();

    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    expect(await screen.findByRole('dialog', { name: '气运分类' })).toBeInTheDocument();
  });

  it('resets mobile search and category through the shared menu action', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: /女性向\s*1/u }));
    fireEvent.change(screen.getAllByRole('searchbox', { name: '搜索气运' })[0], {
      target: { value: '桃花' },
    });

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: '气运筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '重置筛选' }));

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(screen.getAllByRole('searchbox', { name: '搜索气运' })[0]).toHaveValue('');
  });
});
