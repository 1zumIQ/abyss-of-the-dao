import { act, type ReactNode } from 'react';
import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';
import type { LoreCategoryGroup } from '@daoyuan/catalog/lore/domain';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import { LoreCatalogShell } from './LoreCatalogShell';

const GENERATED_AT = '2026-07-27T00:00:00.000Z';
const pathname = vi.hoisted(() => vi.fn(() => '/v51/lore'));
const routerReplace = vi.hoisted(() => vi.fn());

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  usePathname: () => pathname(),
  useRouter: () => ({ replace: routerReplace }),
}); });

vi.mock('@/modules/catalog/lore/client', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    useLoreSearchIndex: (
      _version: string,
      _generatedAt: string,
      expectedEntryIds: readonly number[],
      query: string,
      enabled: boolean,
    ) => {
      const promise = React.useRef<Promise<unknown> | null>(null);
      const [attempt, setAttempt] = React.useState(0);
      const [state, setState] = React.useState<
        | { status: 'idle' | 'loading' }
        | { status: 'error'; recoverable: boolean }
        | { status: 'ready'; hits: Array<{
          key: string;
          matchTier: 0 | 1 | 2 | 3 | 4;
          score: number;
          provider: 'substring';
        }> }
      >({ status: 'idle' });
      const load = React.useCallback(() => {
        promise.current ??= fetch('test:lore-search').then(async (response) => {
          if (!response.ok) throw new Error('search unavailable');
          const value = await response.json() as {
            entries: Array<{ id: number; searchText: string }>;
          };
          if (
            value.entries.length !== expectedEntryIds.length
            || value.entries.some(({ id }) => !expectedEntryIds.includes(id))
          ) throw new TypeError('invalid search closure');
          return value.entries;
        });
        return promise.current;
      }, [expectedEntryIds]);
      React.useEffect(() => {
        if (!enabled) {
          setState({ status: 'idle' });
          return;
        }
        let current = true;
        setState({ status: 'loading' });
        void load().then((value) => {
          if (!current) return;
          const normalized = query.trim().toLocaleLowerCase('zh-CN');
          const entries = value as Array<{ id: number; searchText: string }>;
          setState({
            status: 'ready',
            hits: entries
              .filter(({ searchText }) => (
                searchText.toLocaleLowerCase('zh-CN').includes(normalized)
              ))
              .map(({ id }) => ({
                key: `lore:${id}`,
                matchTier: 1,
                score: 0,
                provider: 'substring',
              })),
          });
        }).catch((error) => {
          if (current) {
            setState({
              status: 'error',
              recoverable: !(error instanceof TypeError),
            });
          }
        });
        return () => {
          current = false;
        };
      }, [attempt, enabled, load, query]);
      return {
        state,
        preload: () => {
          void load().catch(() => undefined);
        },
        retry: () => {
          promise.current = null;
          setAttempt((value) => value + 1);
        },
      };
    },
  };
});

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      children,
      prefetch: _prefetch,
      ...props
    }: {
      href: string;
      children?: ReactNode;
      prefetch?: boolean | null;
    }) => React.createElement('a', { href, ...props }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

const groups: LoreCategoryGroup[] = [{
  category: '境界体系',
  count: 2,
  entries: [
    {
      id: 10,
      category: '境界体系',
      title: '境界',
      keys: [],
    },
    {
      id: 98,
      category: '境界体系',
      title: '炼气期',
      keys: [],
    },
  ],
}];

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function renderShell() {
  return render(
    <WikiCatalogDataProvider>
      <MobileShell tabs={[]} title="设定集" linkComponent={TestLink}>
        <LoreCatalogShell
          version="v51"
          generatedAt={GENERATED_AT}
          groups={groups}
        >
          <div>原始设定内容</div>
        </LoreCatalogShell>
      </MobileShell>
    </WikiCatalogDataProvider>,
  );
}

function searchFor(query: string) {
  fireEvent.change(
    screen.getAllByRole('searchbox', { name: '搜索设定' })[0]!,
    { target: { value: query } },
  );
}

function searchIndexResponse(
  entries: Array<{ id: number; searchText: string }>,
  init?: ResponseInit,
) {
  return new Response(JSON.stringify({
    entries,
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
    },
    ...init,
  });
}

const completeSearchEntries = [
  { id: 10, searchText: '境界\n修行层次总览' },
  { id: 98, searchText: '炼气期\n灵气淬体入门' },
];

afterEach(() => {
  vi.unstubAllGlobals();
  routerReplace.mockReset();
  pathname.mockReturnValue('/v51/lore');
  window.history.replaceState(null, '', '/v51/lore');
});

describe('LoreCatalogShell full-text data', () => {
  it('does not request the full-text index while the normalized query is empty', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderShell();

    await act(async () => Promise.resolve());
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('原始设定内容')).toBeInTheDocument();
  });

  it('keeps the current page visible while waiting for the first search result', async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    }));
    vi.stubGlobal('fetch', fetchMock);

    renderShell();
    searchFor('淬体');

    const loadingState = (await screen.findByText('全文索引加载中', { selector: 'span' }))
      .closest('[role="status"]');
    expect(loadingState).not.toBeNull();
    expect(loadingState).toHaveClass('sr-only');
    expect(loadingState?.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.queryByRole('heading', { name: '搜索结果' })).not.toBeInTheDocument();
    expect(screen.getByText('原始设定内容')).toBeInTheDocument();

    const directory = screen.getAllByRole('navigation', { name: '设定目录' })[0]!;
    expect(within(directory).getByRole('link', { name: '境界' })).toBeInTheDocument();
    expect(within(directory).getByRole('link', { name: '炼气期' })).toBeInTheDocument();

    await act(async () => {
      resolveFetch?.(searchIndexResponse(completeSearchEntries));
    });

    const reader = screen.getByLabelText('设定正文');
    expect(await within(reader).findByRole('heading', { name: '搜索结果' })).toBeInTheDocument();
    expect(within(reader).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
    expect(within(reader).queryByRole('link', { name: '境界' })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('test:lore-search');

    searchFor('');
    expect(await screen.findByText('原始设定内容')).toBeInTheDocument();
    searchFor('淬体');
    expect(
      await within(screen.getByLabelText('设定正文'))
        .findByRole('heading', { name: '搜索结果' }),
    ).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('discards a pending search when the query is cleared', async () => {
    let resolveFetch: ((response: Response) => void) | undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    })));

    renderShell();
    searchFor('淬体');
    expect(await screen.findByText(
      '全文索引加载中',
      { selector: 'span' },
    )).toBeInTheDocument();

    searchFor('');
    expect(await screen.findByText('原始设定内容')).toBeInTheDocument();
    expect(screen.queryByText(
      '全文索引加载中',
      { selector: 'span' },
    )).not.toBeInTheDocument();

    await act(async () => {
      resolveFetch?.(searchIndexResponse(completeSearchEntries));
    });
    expect(screen.queryByRole('heading', { name: '搜索结果' })).not.toBeInTheDocument();
  });

  it('keeps entry content visible while its search navigation index is loading', async () => {
    pathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>(() => {})));

    renderShell();
    searchFor('淬体');

    const loadingLabel = await screen.findByText('正在加载全文索引');
    expect(loadingLabel.closest('.c-lore-search-state')).toHaveClass(
      'c-lore-search-state--inline',
    );
    expect(screen.getByText('原始设定内容')).toBeInTheDocument();
  });

  it('shows an explicit error and retries without hiding the base directory', async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(searchIndexResponse(completeSearchEntries));
    vi.stubGlobal('fetch', fetchMock);

    renderShell();
    searchFor('淬体');

    const errorState = await screen.findByRole('alert');
    expect(errorState).toHaveTextContent('全文搜索暂不可用');
    expect(errorState).toHaveClass(
      'c-catalog-results-state',
      'c-empty-state',
    );
    expect(
      within(screen.getAllByRole('navigation', { name: '设定目录' })[0]!)
        .getByRole('link', { name: '境界' }),
    ).toBeInTheDocument();

    fireEvent.click(within(errorState).getByRole('button', { name: '重新加载' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(
      await within(screen.getByLabelText('设定正文'))
        .findByRole('heading', { name: '搜索结果' }),
    ).toBeInTheDocument();
  });

  it('fails closed when the full-text projection does not cover the light index', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => searchIndexResponse([
      completeSearchEntries[0]!,
    ])));

    renderShell();
    searchFor('境界');

    const errorState = await screen.findByRole('alert');
    expect(errorState).toHaveTextContent('全文搜索暂不可用');
    expect(errorState).toHaveTextContent('搜索数据与当前页面不一致');
    expect(
      within(errorState).queryByRole('button', { name: '重新加载' }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: '搜索结果' })).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: '炼气期' }).length).toBeGreaterThan(0);
  });

  it('uses the same search page state when no lore entry matches', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => searchIndexResponse(
      completeSearchEntries,
    )));

    renderShell();
    searchFor('不存在的设定');

    const emptyTitle = await within(screen.getByLabelText('设定正文'))
      .findByRole('heading', { name: '没有匹配的设定' });
    expect(emptyTitle.closest('.c-catalog-results-state')).toHaveClass(
      'c-empty-state',
    );
    expect(screen.getByRole('heading', { name: '搜索结果' })).toBeInTheDocument();
  });
});
