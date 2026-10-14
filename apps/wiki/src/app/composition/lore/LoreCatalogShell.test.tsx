import { act, type ReactNode } from 'react';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import {
  afterEach,
  beforeEach,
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
import { LoreCatalogView } from './LoreCatalogContent';
import type { CatalogSearchState } from '@/modules/catalog/search/client/use-catalog-search';

const GENERATED_AT = '2026-07-27T00:00:00.000Z';
const pathname = vi.hoisted(() => vi.fn(() => '/v51/lore'));
const routerReplace = vi.hoisted(() => vi.fn());

const searchMocks = vi.hoisted(() => ({
  state: { status: 'idle' } as CatalogSearchState,
  retry: vi.fn(),
  preload: vi.fn(),
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  usePathname: () => pathname(),
  useRouter: () => ({ replace: routerReplace }),
}); });

vi.mock('@/modules/catalog/lore/client', () => ({
  useLoreSearchIndex: (_version: string, _generatedAt: string, _ids: number[], _query: string, enabled: boolean) => ({
    state: enabled ? searchMocks.state : { status: 'idle' },
    retry: searchMocks.retry,
    preload: searchMocks.preload,
  }),
}));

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

function shell() {
  return (
    <WikiCatalogDataProvider>
      <MobileShell tabs={[]} title="设定集" linkComponent={TestLink}>
        <LoreCatalogView
          version="v51"
          data={{ generatedAt: GENERATED_AT, groups }}
        >
          <div>原始设定内容</div>
        </LoreCatalogView>
      </MobileShell>
    </WikiCatalogDataProvider>
  );
}

function renderShell() { return render(shell()); }

function searchFor(query: string) {
  fireEvent.change(
    screen.getAllByRole('searchbox', { name: "Search lore" })[0]!,
    { target: { value: query } },
  );
}

afterEach(async () => {
  await act(async () => cleanup());
  vi.unstubAllGlobals();
  routerReplace.mockReset();
  pathname.mockReturnValue('/v51/lore');
  window.history.replaceState(null, '', '/v51/lore');
});

beforeEach(() => {
  searchMocks.state = { status: 'idle' };
  searchMocks.retry.mockReset();
  searchMocks.preload.mockReset();
});

function ready(keys: number[]): CatalogSearchState {
  return {
    status: 'ready', provider: 'substring', isUpdating: false,
    hits: keys.map((id) => ({ key: `lore:${id}`, matchTier: 1, score: 0, provider: 'substring' })),
  };
}

describe('LoreCatalogShell search presentation', () => {
  it('keeps the base directory visible before search is active', () => {
    renderShell();
    expect(screen.getByText('原始设定内容')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: "Search results" })).not.toBeInTheDocument();
  });

  it.each(['/v51/lore', '/v51/lore/category/10-entry'])('keeps content and navigation available while loading on %s', async (path) => {
    pathname.mockReturnValue(path);
    searchMocks.state = { status: 'loading' };
    renderShell();
    searchFor('淬体');
    expect((await screen.findAllByText("Loading lore search data")).length).toBeGreaterThan(0);
    expect(screen.getByText('原始设定内容')).toBeInTheDocument();
    const directory = screen.getAllByRole('navigation', { name: "Lore directory" })[0]!;
    expect(within(directory).getByRole('link', { name: '境界' })).toHaveAttribute(
      'href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C?q=%E6%B7%AC%E4%BD%93',
    );
  });

  it('renders search hits and restores the base page when cleared', async () => {
    searchMocks.state = ready([98]);
    renderShell();
    searchFor('淬体');
    const reader = screen.getByLabelText("Lore content");
    expect(await within(reader).findByRole('heading', { name: "Search results" })).toBeInTheDocument();
    expect(within(reader).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
    expect(within(reader).queryByRole('link', { name: '境界' })).not.toBeInTheDocument();
    searchFor('');
    expect(await screen.findByText('原始设定内容')).toBeInTheDocument();
  });

  it.each([true, false])('offers recovery appropriate to recoverable=%s while keeping navigation', async (recoverable) => {
    searchMocks.state = { status: 'error', recoverable, reason: recoverable ? 'provider-failed' : 'stale-resource' };
    renderShell();
    searchFor('淬体');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Full-text search is currently unavailable");
    expect(screen.getAllByRole('link', { name: '境界' }).length).toBeGreaterThan(0);
    if (recoverable) {
      fireEvent.click(within(alert).getByRole('button', { name: "Reload" }));
      expect(searchMocks.retry).toHaveBeenCalledOnce();
    } else {
      expect(within(alert).getByRole('button', { name: "Refresh page" })).toBeInTheDocument();
      expect(within(alert).queryByRole('button', { name: "Reload" })).not.toBeInTheDocument();
    }
  });

  it('shows an empty result page when the provider returns no hits', async () => {
    searchMocks.state = ready([]);
    renderShell();
    searchFor('不存在的设定');
    expect(await within(screen.getByLabelText("Lore content")).findByRole('heading', { name: "No matching lore entries" })).toBeInTheDocument();
  });
});
