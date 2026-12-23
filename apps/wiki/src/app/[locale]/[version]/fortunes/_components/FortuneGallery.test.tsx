import { translate } from '@daoyuan/i18n/core';
import { messages as fortuneCopy } from './messages';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { VersionKey } from '@daoyuan/content/versioning';
import { renderToStaticMarkup } from 'react-dom/server';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { fortuneDescriptionsCodec, type FortuneDescriptionsData } from '@/features/fortune/contracts';
import { WIKI_CATALOG_PROJECTION_REVISION_HEADER } from '@/shared/catalog/projection-contracts';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { installSynchronousAnimationFrame } from '@daoyuan/config/testing/install-synchronous-animation-frame';
import type { FortuneSummaryData } from '@/features/fortune/contracts';
import { FortuneDirectory } from "./FortuneDirectory";
import { FortuneGallery } from "./FortuneGallery";
import { FortunePageProvider } from "./FortunePageProvider";

const catalogSearchStateOverride = vi.hoisted(() => ({
  current: null as null
    | { status: 'loading' }
    | {
        status: 'ready';
        provider: 'substring';
        isUpdating: boolean;
        hits: Array<{
          key: string;
          matchTier: 0 | 1 | 2 | 3 | 4;
          score: number;
          provider: 'substring';
        }>;
      },
}));

vi.mock('@/shared/search/use-catalog-search', async (importOriginal) => {
  const actual = await importOriginal<
    typeof import('@/shared/search/use-catalog-search')
  >();
  return {
    ...actual,
    useCatalogSearch: ({ query, enabled }: { query: string; enabled: boolean }) => ({
      state: !enabled
        ? { status: 'idle' as const }
        : catalogSearchStateOverride.current ?? {
            status: 'ready' as const,
            provider: 'substring' as const,
            isUpdating: false,
            hits: query.includes('稳定')
              ? [{
                  key: 'fortune:2',
                  matchTier: 3 as const,
                  score: 0,
                  provider: 'substring' as const,
                }]
              : [],
          },
      preload: () => undefined,
      retry: () => undefined,
    }),
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

const mockSampleData: FortuneSummaryData = {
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
      tiandao: 0,
      jiuqi: 0,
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
      name: '机缘',
    },
    {
      id: 2,
      category: 'restricted',
      name: '稳扎稳打',
    },
    {
      id: 3,
      category: 'female',
      name: '桃花照命',
    },
  ],
};

const mockDescriptions: FortuneDescriptionsData = {
  sourceVersion: 'v52',
  generatedAt: '2026-07-03T00:00:00.000Z',
  descriptions: [
    { id: 1, description: '更容易撞见高阶机缘。' },
    { id: 2, description: '修行速度稳定。' },
    { id: 3, description: '社交剧情更易展开。' },
  ],
};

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
  initialSearch = '',
  data = mockSampleData,
  version: VersionKey = 'v52',
) {
  window.history.replaceState(null, '', `/${version}/fortunes${initialSearch}`);
  vi.stubGlobal('fetch', fetchImpl);
  const result = render(
    <WikiCatalogDataProvider>
      <MobileShell tabs={[]} title="气运库" linkComponent={TestLink}>
        <FortunePageProvider version={version} initialData={data}>
          <FortuneDirectory />
          <FortuneGallery />
        </FortunePageProvider>
      </MobileShell>
    </WikiCatalogDataProvider>,
  );
  await waitFor(() => {
    expect(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0])
      .toHaveValue(new URLSearchParams(initialSearch).get('q') ?? '');
  });
  return result;
}

describe('FortuneGallery', () => {
  beforeEach(() => {
    // Run the grid's deferred measurement frames synchronously so their state
    // updates land inside act instead of on jsdom's ~18ms animation timer.
    installSynchronousAnimationFrame();
  });

  afterEach(() => {
    catalogSearchStateOverride.current = null;
    vi.unstubAllGlobals();
  });

  it('renders server-provided data in the initial HTML', () => {
    const markup = renderToStaticMarkup(
      <WikiCatalogDataProvider>
        <FortunePageProvider version="v52" initialData={mockSampleData}>
          <FortuneGallery />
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

    expect(screen.getByRole('button', { name: /All\s*3/u })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'True fortunes' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();

    const searchBoxes = screen.getAllByRole('searchbox', { name: "Search fortunes" });
    fireEvent.change(searchBoxes[0], { target: { value: '稳定' } });
    expect(new URLSearchParams(window.location.search).get('q')).toBe('稳定');

    expect(await screen.findByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    await waitFor(() => {
      expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: "Filter actions" });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    expect(await screen.findByText(translate(fortuneCopy, 'en', 'visibleFortuneCount', { p0: 1, p1: 3 }))).toBeInTheDocument();
  });

  it('keeps the full fortune grid visible while the first search loads', async () => {
    catalogSearchStateOverride.current = { status: 'loading' };

    await renderFortunePage(
      vi.fn(async () => descriptionResponse()),
      '?q=%E6%96%B0%E6%9F%A5%E8%AF%A2',
    );

    const progress = screen.getByText("Loading search");
    expect(progress).toHaveAttribute('role', 'status');
    expect(screen.getByText("Loading search data")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
  });

  it('keeps completed fortune results visible while the next query updates', async () => {
    catalogSearchStateOverride.current = {
      status: 'ready',
      provider: 'substring',
      isUpdating: true,
      hits: [{
        key: 'fortune:2',
        matchTier: 1,
        score: 0,
        provider: 'substring',
      }],
    };

    await renderFortunePage(
      vi.fn(async () => descriptionResponse()),
      '?q=%E6%96%B0%E6%9F%A5%E8%AF%A2',
    );

    const progress = screen.getAllByText("Updating results");
    expect(progress).toHaveLength(2);
    expect(progress.some((element) => element.getAttribute('role') === 'status')).toBe(true);
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '桃花照命' })).not.toBeInTheDocument();

    catalogSearchStateOverride.current = {
      status: 'ready',
      provider: 'substring',
      isUpdating: false,
      hits: [{
        key: 'fortune:1',
        matchTier: 1,
        score: 0,
        provider: 'substring',
      }],
    };
    fireEvent.change(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0], {
      target: { value: '机缘' },
    });

    expect(await screen.findByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '稳扎稳打' })).not.toBeInTheDocument();
    expect(screen.queryAllByText("Updating results")).toHaveLength(0);
  });

  it('restores fortune search and highlights from q on hydration', async () => {
    await renderFortunePage(
      vi.fn(async () => descriptionResponse()),
      '?q=%E7%A8%B3%E5%AE%9A',
    );

    expect(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0]).toHaveValue('稳定');
    expect(await screen.findByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '稳扎稳打' }));

    expect(await screen.findByText('稳定')).toBeInTheDocument();
    expect(within(screen.getByLabelText("Fortune details")).getByRole('mark')).toHaveTextContent('稳定');
  });

  it('filters by category via the sidebar directory', async () => {
    const { container } = await renderFortunePage();
    const directory = within(container).getByRole('navigation', {
      name: "Fortune categories",
    });

    fireEvent.click(within(directory).getByRole('button', { name: /Female-oriented\s*1/u }));

    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'True fortunes' })).not.toBeInTheDocument();
  });

  it('resets the filter by clicking the all entry', async () => {
    const { container } = await renderFortunePage();
    const directory = within(container).getByRole('navigation', {
      name: "Fortune categories",
    });

    fireEvent.click(within(directory).getByRole('button', { name: /Female-oriented\s*1/u }));
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();

    // Showing every category remounts the grids; each queues its virtualizer
    // enable one microtask after mount, which the async act lets commit.
    await act(async () => {
      fireEvent.click(within(directory).getByRole('button', { name: /All\s*3/u }));
    });

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
  });

  it('filters companion fortunes and shows the bound root before loading effects', async () => {
    await renderFortunePage(vi.fn(() => new Promise<Response>(() => {})), '', {
      ...mockSampleData,
      stats: {
        fortuneCount: 5,
        byCategory: { ...mockSampleData.stats.byCategory, tiandao: 1, jiuqi: 1 },
      },
      categories: [
        ...mockSampleData.categories,
        { id: 'tiandao', label: '天道伴生气运', count: 1 },
        { id: 'jiuqi', label: '玖柒伴生气运', count: 1 },
      ],
      fortunes: [
        ...mockSampleData.fortunes,
        { id: 750, category: 'tiandao', name: '天·杂鱼读档', spiritRoot: '时空灵根' },
        { id: 760, category: 'jiuqi', name: '玖·彼岸花开', spiritRoot: '彼岸灵根' },
      ],
    }, 'v57');
    expect(screen.getAllByPlaceholderText('Search names, effects or spirit roots').length).toBeGreaterThan(0);
    fireEvent.click(screen.getByRole('button', { name: /Jiuqi companions/u }));
    expect(screen.queryByRole('button', { name: '天·杂鱼读档' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '玖·彼岸花开' }));
    const panel = screen.getByLabelText('Fortune details');
    expect(panel).toHaveTextContent('彼岸灵根');
    expect(panel).toHaveTextContent('Single use');
  });

  it('shows fortune details in the bottom panel when an item is clicked', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(screen.getByRole('heading', { name: '机缘' })).toBeInTheDocument();
    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();
    const detailPanel = screen.getByLabelText("Fortune details");
    expect(detailPanel).toHaveTextContent('True fortunes');
    expect(detailPanel).toHaveTextContent('#1');
  });

  it('keeps selection and details current across hover and keyboard focus', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));
    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();

    fireEvent.mouseEnter(screen.getByRole('button', { name: '稳扎稳打' }));

    expect(await screen.findByText('修行速度稳定。')).toBeInTheDocument();
    expect(screen.queryByText('更容易撞见高阶机缘。')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: '机缘' })).not.toHaveAttribute('aria-current');

    fireEvent.focus(screen.getByRole('button', { name: '机缘' }));

    expect(await screen.findByText('更容易撞见高阶机缘。')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '机缘' })).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: '稳扎稳打' })).not.toHaveAttribute('aria-current');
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
    expect(loadingState).toHaveTextContent("Loading effect…");
    expect(loadingState.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.getByLabelText("Fortune details")).toHaveAttribute('aria-live', 'polite');

    fireEvent.mouseEnter(screen.getByRole('button', { name: '稳扎稳打' }));
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolveResponse?.(descriptionResponse());
    expect(await screen.findByText('修行速度稳定。')).toBeInTheDocument();
  });



  it('shows a clear retry action when description loading fails', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response('unavailable', { status: 503 }))
      .mockResolvedValueOnce(descriptionResponse());
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));

    expect(await screen.findByText(fortuneCopy.en.fortuneEffectFailed)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: "Reload" }));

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
      await screen.findByText(/latest effect/),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /Reload/u }),
    ).not.toBeInTheDocument();
    expect(screen.queryByText('更容易撞见高阶机缘。')).not.toBeInTheDocument();
  });

  it('keeps detail recovery independent from a successful search', async () => {
    const fetchMock = vi.fn(async () => new Response('unavailable', {
      status: 503,
    }));
    await renderFortunePage(fetchMock);

    fireEvent.click(screen.getByRole('button', { name: '机缘' }));
    expect(await screen.findByText(fortuneCopy.en.fortuneEffectFailed)).toBeInTheDocument();

    fireEvent.change(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0], {
      target: { value: '稳定' },
    });

    await waitFor(() => {
      expect(screen.getAllByRole('alert')).toHaveLength(1);
    });
    expect(screen.getByRole('button', {
      name: "Reload",
    })).toBeInTheDocument();
    expect(screen.queryByRole('button', {
      name: "Retry search",
    })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', {
      name: "Filter actions",
    });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    expect(
      await screen.findByText(translate(fortuneCopy, 'en', 'visibleFortuneCount', { p0: 1, p1: 3 })),
    ).toBeInTheDocument();
  });

  it('shows the empty results message when no fortune matches', async () => {
    await renderFortunePage();

    fireEvent.change(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0], {
      target: { value: '不存在的气运' },
    });

    await screen.findByText("No matching fortunes");
  });

  it('does not load descriptions for a blank query', async () => {
    const fetchMock = vi.fn(async () => descriptionResponse());
    await renderFortunePage(fetchMock);

    fireEvent.change(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0], {
      target: { value: '   ' },
    });

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('searches through the mobile shell and applies its category selection', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: "Search fortunes" }));
    const mobileSearch = within(screen.getByRole('search')).getByRole('searchbox', {
      name: "Search fortunes",
    });
    expect(mobileSearch).toHaveFocus();
    fireEvent.change(mobileSearch, { target: { value: '稳定' } });
    expect(new URLSearchParams(window.location.search).get('q')).toBe('稳定');
    expect(await screen.findByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '机缘' })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: "Cancel" }));
    expect(screen.queryByRole('search')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Search fortunes" })).toHaveFocus();
    expect(screen.getByRole('searchbox', { name: "Search fortunes" })).toHaveValue('稳定');

    fireEvent.pointerDown(screen.getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    expect(await screen.findByRole('menu')).toBeInTheDocument();
    const filterActions = screen.getByRole('group', { name: "Filter actions" });

    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    const categories = await screen.findByRole('dialog', { name: "Fortune categories" });
    fireEvent.click(within(categories).getByRole('button', { name: /Female-oriented/u }));
    expect(within(categories).getByRole('button', { name: /Female-oriented/u })).toHaveAttribute('aria-current', 'true');
    fireEvent.click(within(categories).getByRole('button', { name: translate(fortuneCopy, 'en', 'showResults', { count: 0 }) }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: "Fortune categories" })).not.toBeInTheDocument();
    });
    expect(screen.getByRole('status')).toHaveTextContent(/No matching fortunes/u);
    expect(screen.queryByRole('button', { name: '稳扎稳打' })).not.toBeInTheDocument();
  });

  it('resets mobile search and category through the shared menu action', async () => {
    await renderFortunePage();

    fireEvent.click(screen.getByRole('button', { name: /Female-oriented\s*1/u }));
    fireEvent.change(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0], {
      target: { value: '桃花' },
    });

    fireEvent.pointerDown(
      screen.getByRole('button', { name: "Open filters and settings" }),
      { button: 0, ctrlKey: false },
    );
    const filterActions = await screen.findByRole('group', { name: "Filter actions" });
    // Resetting remounts the grids; each queues its virtualizer enable one
    // microtask after mount, which the async act lets commit.
    await act(async () => {
      fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Reset filters" }));
    });

    expect(screen.getByRole('button', { name: '机缘' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '稳扎稳打' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '桃花照命' })).toBeInTheDocument();
    expect(screen.getAllByRole('searchbox', { name: "Search fortunes" })[0]).toHaveValue('');
  });
});
