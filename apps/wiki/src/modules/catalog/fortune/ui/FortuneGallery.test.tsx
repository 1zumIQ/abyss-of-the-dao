import { afterEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { renderToStaticMarkup } from 'react-dom/server';
import { buildSearchText, filterBySearchText, normalizeSearchQuery } from '@daoyuan/catalog/search';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import {
  fortuneDescriptionsCodec,
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
  type FortuneDescriptionsData,
} from '@/modules/catalog/client-data/domain';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import type {
  FortuneSummaryData,
  FortuneSummaryRecord,
} from '@/modules/catalog/fortune/contracts';
import { FortuneDirectory } from './FortuneDirectory';
import { FortuneGallery } from './FortuneGallery';
import { FortunePageProvider } from './FortunePageProvider';

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

const mockSampleData: FortuneSummaryData = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-03T00:00:00.000Z',
  descriptionsRevision: 'test-descriptions-revision',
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
      name: '机缘',
    },
    {
      id: 2,
      category: 'restricted',
      categoryLabel: '普通气运',
      name: '稳扎稳打',
    },
    {
      id: 3,
      category: 'female',
      categoryLabel: '女性向',
      name: '桃花照命',
    },
  ],
};

const mockDescriptions: FortuneDescriptionsData = {
  sourceVersion: 'v52',
  generatedAt: mockSampleData.generatedAt,
  descriptions: [
    { id: 1, description: '更容易撞见高阶机缘。' },
    { id: 2, description: '修行速度稳定。' },
    { id: 3, description: '社交剧情更易展开。' },
  ],
};

const searchFortunes = (
  fortunes: readonly FortuneSummaryRecord[],
  query: string,
  descriptions: ReadonlyMap<number, string>,
) => filterBySearchText(
  fortunes,
  normalizeSearchQuery(query),
  (fortune) => buildSearchText([
    fortune.name,
    descriptions.get(fortune.id) ?? '',
    fortune.categoryLabel,
  ]),
);

function descriptionResponse(
  data: FortuneDescriptionsData = mockDescriptions,
  status = 200,
): Response {
  return new Response(JSON.stringify(fortuneDescriptionsCodec.encode(data)), {
    status,
    headers: {
      'Content-Type': 'application/json',
      [WIKI_CATALOG_PROJECTION_REVISION_HEADER]:
        mockSampleData.descriptionsRevision,
    },
  });
}

async function renderFortunePage(
  fetchImpl: typeof fetch = vi.fn(async () => descriptionResponse()),
) {
  vi.stubGlobal('fetch', fetchImpl);
  const result = render(
    <WikiCatalogDataProvider>
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        <FortunePageProvider version="v52" initialData={mockSampleData}>
          <FortuneDirectory />
          <FortuneGallery searchFortunes={searchFortunes} />
        </FortunePageProvider>
      </MobileShell>
    </WikiCatalogDataProvider>,
  );
  await waitFor(() => {
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
  });
  return result;
}

describe('FortuneGallery', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('renders server-provided data in the initial HTML', () => {
    const markup = renderToStaticMarkup(
      <WikiCatalogDataProvider>
        <FortunePageProvider version="v52" initialData={mockSampleData}>
          <FortuneGallery searchFortunes={searchFortunes} />
        </FortunePageProvider>
      </WikiCatalogDataProvider>,
    );

    expect(markup).toContain('机缘');
    expect(markup).not.toContain('更容易撞见高阶机缘。');
    expect(markup).not.toContain('aria-busy="true"');
  });

  it('renders a searchable fortune grid with category headers', async () => {
    const fetchMock = vi.fn(async () => descriptionResponse());
    await renderFortunePage(fetchMock);

    expect(screen.getAllByRole('searchbox', { name: '搜索气运' }).length).toBeGreaterThan(0);
    expect(screen.getByRole('button', { name: /全部\s*3/u })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '真气运' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const searchBoxes = screen.getAllByRole('searchbox', { name: '搜索气运' });
    fireEvent.change(searchBoxes[0], { target: { value: '稳定' } });

    expect(await screen.findByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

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
    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();
    const detailPanel = screen.getByLabelText('气运详情');
    expect(detailPanel).toHaveTextContent('真气运');
    expect(detailPanel).toHaveTextContent('#1');
  });

  it('updates the detail panel when hovering a different item', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));
    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByRole('button', { name: '稳扎稳打' }));

    expect(await screen.findByText('修行速度稳定。')).toBeInTheDocument();
    expect(screen.queryByText('更容易撞见高阶机缘。')).not.toBeInTheDocument();
  });

  it('shows the light detail shell while descriptions load and shares one request', async () => {
    let resolveResponse: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    }));
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(screen.getByRole('heading', { name: '机缘' })).toBeInTheDocument();
    const loadingState = screen.getByRole('status');
    expect(loadingState).toHaveTextContent('正在加载效果描述…');
    expect(loadingState.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.getByLabelText('气运详情')).toHaveAttribute('aria-live', 'polite');

    fireEvent.mouseEnter(screen.getByRole('button', { name: '稳扎稳打' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveResponse?.(descriptionResponse());
    expect(await screen.findByText('修行速度稳定。')).toBeInTheDocument();
  });

  it('waits for descriptions before showing final effect-search results', async () => {
    let resolveResponse: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveResponse = resolve;
    }));
    await renderFortunePage(fetchMock);

    fireEvent.change(screen.getAllByRole('searchbox', { name: '搜索气运' })[0], {
      target: { value: '稳定' },
    });

    const loadingState = await screen.findByRole('status');
    expect(loadingState).toHaveTextContent('正在载入效果描述，以完成搜索…');
    expect(loadingState).toHaveClass(
      'c-catalog-results-state',
      'c-empty-state',
    );
    expect(loadingState.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByText('没有匹配的气运')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '稳扎稳打' })).not.toBeInTheDocument();

    resolveResponse?.(descriptionResponse());

    expect(await screen.findByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
  });

  it('shows a clear retry action when description loading fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(descriptionResponse());
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(await screen.findByText('效果描述加载失败。')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '重新加载气运详情' }));

    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('fails closed when the description id set does not match the light shell', async () => {
    const incompleteDescriptions: FortuneDescriptionsData = {
      ...mockDescriptions,
      descriptions: mockDescriptions.descriptions.slice(0, 2),
    };
    const fetchMock = vi.fn(async () => descriptionResponse(incompleteDescriptions));
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(
      await screen.findByText('效果描述与当前页面不一致，请刷新页面后再试。'),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /重新加载/u }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('更容易撞见高阶机缘。')).not.toBeInTheDocument();
  });

  it('announces one recovery action when search and detail share a failure', async () => {
    const fetchMock = vi.fn(async () => new Response('unavailable', {
      status: 503,
    }));
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));
    expect(await screen.findByText('效果描述加载失败。')).toBeInTheDocument();

    fireEvent.change(screen.getAllByRole('searchbox', { name: '搜索气运' })[0], {
      target: { value: '稳定' },
    });

    await waitFor(() => {
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    });
    expect(screen.getByRole('alert')).toHaveClass(
      'c-catalog-results-state',
      'c-empty-state',
    );
    expect(
      screen.getByRole('button', { name: '重新加载搜索数据' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: '重新加载气运详情' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText('效果描述加载失败，请先在搜索区域恢复数据。'),
    ).toBeInTheDocument();

    fireEvent.pointerDown(
      screen.getByRole('button', { name: '打开筛选与设置菜单' }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', {
      name: '气运筛选操作',
    });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    expect(
      await screen.findByText('效果描述加载失败，搜索暂不可用'),
    ).toBeInTheDocument();
    expect(screen.queryByText('当前显示 0 / 3 条气运')).not.toBeInTheDocument();
  });

  it('uses the same results state component when no fortune matches', async () => {
    await renderFortunePage();

    fireEvent.change(screen.getAllByRole('searchbox', { name: '搜索气运' })[0], {
      target: { value: '不存在的气运' },
    });

    const emptyTitle = await screen.findByText('没有匹配的气运');
    expect(emptyTitle.closest('.c-catalog-results-state')).toHaveClass(
      'c-empty-state',
    );
  });

  it('does not load descriptions for a blank query', async () => {
    const fetchMock = vi.fn(async () => descriptionResponse());
    await renderFortunePage(fetchMock);

    fireEvent.change(screen.getAllByRole('searchbox', { name: '搜索气运' })[0], {
      target: { value: '   ' },
    });

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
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
