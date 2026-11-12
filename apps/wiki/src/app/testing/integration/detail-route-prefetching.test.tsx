import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import { act } from 'react';
import type { ReactNode } from 'react';
import { MarkdownSection } from '@/shared/terms/MarkdownSection';
import { LoreCatalogShell } from '@/features/lore/LoreCatalogShell';
import { LoreDirectory } from '@/features/lore/LoreDirectory';
import { groupRankedLoreEntries } from '@/features/lore/lore-filtering';
import { LoreCategoryPage, LoreIndexPage } from '@/features/lore/LoreDirectoryPages';
import { LoreEntryPage } from '@/features/lore/LoreEntryPage';
import { builtinLoreSource } from '@/features/lore/lore-source';
import { StandaloneCharacterPage } from '@/app/[locale]/[version]/characters/[name]/_components/StandaloneCharacterPage';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { navigateDocumentHref } from '@daoyuan/content/terms/popover';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import type { CharacterRecord } from '@daoyuan/content/character/domain';
import type { LoreCategoryGroup, LoreIndexEntry, LoreRecord } from '@daoyuan/content/lore/domain';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C'));
const mockUseSearchParams = vi.hoisted(() => vi.fn(() => new URLSearchParams(window.location.search)));
const mockRouterReplace = vi.hoisted(() => vi.fn());
const mockRouterPush = vi.hoisted(() => vi.fn());
const loreSearchFixtures = vi.hoisted(() => [
  [
    { id: 10, searchText: '境界\n境界体系\n境界说明' },
    { id: 98, searchText: '炼气期\n境界体系\n灵气淬体入门' },
  ],
  [
    { id: 74, searchText: '突破丹药\n丹药价格\n灵石消耗' },
    { id: 67, searchText: '仙界天骄大比\n参赛需要缴纳灵石押金' },
    { id: 88, searchText: '报名规则\n灵石押金退还规则' },
    { id: 19, searchText: '玄天界灵石体系\n玄天界货币说明' },
  ],
  [
    { id: 19, searchText: '玄天界灵石体系\n玄天界货币说明' },
    { id: 74, searchText: '突破丹药\n丹药价格\n灵石消耗' },
    { id: 67, searchText: '仙界天骄大比\n飞升者必须参与' },
  ],
]);

// Every rendered page supplies a search session for its version.
vi.mock('@/shared/search/CatalogSearchSessionProvider', () => ({
  useCatalogSearchSession: (version: string) => ({
    sourceVersion: version,
    searchRevision: `sha256:${'a'.repeat(64)}`,
    token: 'a'.repeat(64),
  }),
}));

vi.mock('@/shared/search/search-provider', async () => {
  const actual = await vi.importActual<
    typeof import('@/shared/search/search-provider')
  >('@/shared/search/search-provider');
  const { matchCatalogSearchDocumentsSubstring } =
    await import('@daoyuan/search/substring');
  const { createSubstringSearchProvider } = await import('@daoyuan/search/substring');
  return {
    ...actual,
    // Stub only the resource-loading boundary: serve fixture documents to
    // the real substring search and ranking logic.
    getWikiCatalogSearchProvider: (
      _identity: unknown,
      _session: unknown,
      expectedKeys: readonly string[],
    ) => {
      const documents = (loreSearchFixtures.find((entries) => (
        entries.length === expectedKeys.length && entries.every(({ id }) => expectedKeys.includes(`lore:${id}`))
      )) ?? []).map((entry) => {
        const [title] = entry.searchText.split('\n');
        return {
          key: `lore:${entry.id}`,
          title: title ?? '',
          aliases: [] as string[],
          keywords: [] as string[],
          content: entry.searchText,
          pinyin: [] as string[],
          pinyinInitials: '',
        };
      });
      return createSubstringSearchProvider({
        provider: 'substring',
        search: (query) => matchCatalogSearchDocumentsSubstring(documents, query),
      });
    },
  };
});

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ push: mockRouterPush, replace: mockRouterReplace }),
  useSearchParams: () => mockUseSearchParams(),
}); });

vi.mock('@daoyuan/content/terms/popover', async () => {
  const actual = await vi.importActual<typeof import('@daoyuan/content/terms/popover')>(
    '@daoyuan/content/terms/popover',
  );
  return {
    ...actual,
    navigateDocumentHref: vi.fn(),
  };
});

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');

  return {
    __esModule: true,
    default: ({
      href,
      prefetch: _prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      ...props,
    }, children),
    useLinkStatus: () => ({ pending: false }),
  };
});

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function TestMobileShell({ children }: { children?: ReactNode }) {
  return (
    <MobileShell tabs={[]} title="Lore" linkComponent={TestLink}>
      {children}
    </MobileShell>
  );
}

function getMobileTopbar(): HTMLElement {
  return screen.getByRole('banner');
}

function openMobileLoreSearch(): HTMLElement {
  fireEvent.click(within(getMobileTopbar()).getByRole('button', { name: "Search lore" }));
  return within(getMobileTopbar()).getByRole('searchbox', { name: "Search lore" });
}

describe('MarkdownSection detail route prefetching', () => {

  it('prioritizes character links over lore links when the same term matches both', () => {
    render(
      <MarkdownSection
        value="相关：境界"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[
          {
            terms: ['境界'],
            href: '/v51/characters/%E5%A2%83%E7%95%8C',
          },
        ]}
        loreLinks={[
          {
            terms: ['境界'],
            href: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
          },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: '境界' });
    expect(link).toHaveAttribute('href', '/v51/characters/%E5%A2%83%E7%95%8C');
  });

  it('opens a shared popover for duplicate markdown terms and delegates the selected action', () => {
    const onNavigateCharacterLink = vi.fn();
    const onNavigateLoreLink = vi.fn();
    const characterLink = {
      terms: ['苏琉璃', '东极青木域'],
      href: '/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83',
      target: {
        kind: 'character' as const,
        version: 'v51' as const,
        name: '苏琉璃',
      },
    };
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        version: 'v51' as const,
        entry: {
          id: 89,
          category: '地点' as const,
          title: '东极青木域',
        },
      },
    };
    render(
      <MarkdownSection
        value="相关：东极青木域"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[characterLink]}
        loreLinks={[loreLink]}
        onNavigateCharacterLink={onNavigateCharacterLink}
        onNavigateLoreLink={onNavigateLoreLink}
      />,
    );

    const link = screen.getByRole('link', { name: '东极青木域' });
    expect(link).toHaveAttribute('href', loreLink.href);

    fireEvent.click(link);

    const shadowRoot = document.querySelector('dao-term-popover')?.shadowRoot;
    if (!shadowRoot) throw new Error('Expected the shared term dialog');
    const popover = within(shadowRoot as unknown as HTMLElement);
    expect(popover.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
    expect(onNavigateCharacterLink).not.toHaveBeenCalled();

    fireEvent.click(popover.getByRole('button', { name: /苏琉璃/u }));
    expect(popover.getByRole('dialog', { name: '苏琉璃' })).toBeInTheDocument();

    fireEvent.click(popover.getByRole('button', { name: 'Open entry' }));

    expect(onNavigateCharacterLink).toHaveBeenCalledWith(characterLink, '东极青木域');
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
  });

  it('renders lore links with the lore detail href', () => {
    render(
      <MarkdownSection
        value="设定：境界"
        characterNames={[]}
        excludeNames={[]}
        loreLinks={[
          {
            terms: ['境界'],
            href: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
          },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: '境界' });
    expect(link).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('preserves canonical generated links in standalone document mode', () => {
    render(
      <MarkdownSection
        value="相关人物：乔梦玉。设定：境界"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[
          {
            terms: ['乔梦玉'],
            href: '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
          },
        ]}
        loreLinks={[
          {
            terms: ['境界'],
            href: '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C',
          },
        ]}
        termLinkNavigation="document"
      />,
    );

    const characterLink = screen.getByRole('link', { name: '乔梦玉' });
    expect(characterLink).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    const loreLink = screen.getByRole('link', { name: '境界' });
    expect(loreLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');

  });

  it('uses document navigation for duplicate term popover actions on standalone pages', () => {
    const characterLink = {
      terms: ['苏琉璃', '东极青木域'],
      href: '/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83',
      target: {
        kind: 'character' as const,
        version: 'v51' as const,
        name: '苏琉璃',
      },
    };
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        version: 'v51' as const,
        entry: {
          id: 89,
          category: '地点' as const,
          title: '东极青木域',
        },
      },
    };

    const mockNavigateDocumentHref = navigateDocumentHref as MockedFunction<typeof navigateDocumentHref>;
    mockNavigateDocumentHref.mockReset();

    render(
      <MarkdownSection
        value="相关：东极青木域"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[characterLink]}
        loreLinks={[loreLink]}
        termLinkNavigation="document"
      />,
    );

    fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));

    const shadowRoot = document.querySelector('dao-term-popover')?.shadowRoot;
    if (!shadowRoot) throw new Error('Expected the shared term dialog');
    const popover = within(shadowRoot as unknown as HTMLElement);

    fireEvent.click(popover.getByRole('button', { name: /苏琉璃/u }));
    fireEvent.click(popover.getByRole('button', { name: 'Open entry' }));

    expect(mockNavigateDocumentHref).toHaveBeenCalledWith('/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83');
  });

  it('removes a mounted shared popover when the markdown host unmounts', () => {
    const characterLink = {
      terms: ['苏琉璃', '东极青木域'],
      href: '/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83',
      target: {
        kind: 'character' as const,
        version: 'v51' as const,
        name: '苏琉璃',
      },
    };
    const loreLink = {
      terms: ['东极青木域'],
      href: '/v51/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
      target: {
        kind: 'lore' as const,
        version: 'v51' as const,
        entry: {
          id: 89,
          category: '地点' as const,
          title: '东极青木域',
        },
      },
    };

    const view = render(
      <MarkdownSection
        value="相关：东极青木域"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[characterLink]}
        loreLinks={[loreLink]}
      />,
    );

    fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));
    expect(document.querySelector('dao-term-popover')).not.toBeNull();

    view.unmount();

    expect(document.querySelector('dao-term-popover')).toBeNull();
  });
});

const baseCharacter = {
  id: 1,
  name: '林若悠',
  aliases: [],
  enabled: true,
  sourceComment: '林若悠',
  affiliation: '玉灵宫',
  affiliations: ['玉灵宫'],
  gender: '女',
  world: '玄天界',
  realm: '元婴期',
  realmTier: '元婴期',
  rawText: '林若悠',
  images: [],
} satisfies CharacterRecord;

describe('StandaloneCharacterPage detail route navigation', () => {
  it('preserves the section navigation and canonical workshop link', async () => {
    mockUsePathname.mockReturnValue('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    render(<WikiRouteHeader version="v51" section="character" />);
    fireEvent.click(screen.getByRole('button', { name: "Switch section: Characters" }));
    expect(screen.getByRole('link', { name: "Characters", current: "page" })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: "Lore" })).toHaveAttribute('href', '/v51/lore');
    expect(screen.getByRole('link', { name: "Workshop" })).toHaveAttribute('href', '/workshop');
    await flushPendingUpdates();
  });

  it('renders canonical neighboring character links', () => {
    const previousCharacter = { ...baseCharacter, id: 2, name: '乔梦玉' } satisfies CharacterRecord;
    const nextCharacter = { ...baseCharacter, id: 3, name: '苏明月' } satisfies CharacterRecord;

    render(
      <StandaloneCharacterPage
        entry={{ kind: 'builtin', version: 'v51', character: baseCharacter }}
        navigationCharacters={[previousCharacter, baseCharacter, nextCharacter]}
      />,
    );

    const bottomNav = screen.getByRole('navigation', { name: "Character navigation" });
    expect(within(bottomNav).getByRole('link', { name: /Previous character\s*乔梦玉/u })).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(within(bottomNav).getByRole('link', { name: /Next character\s*苏明月/u })).toHaveAttribute('href', '/v51/characters/%E8%8B%8F%E6%98%8E%E6%9C%88');

  });

  it('renders canonical generated markdown character links', () => {
    const linkedCharacter = { ...baseCharacter, id: 2, name: '乔梦玉' } satisfies CharacterRecord;

    render(
      <StandaloneCharacterPage
        entry={{
          kind: 'builtin',
          version: 'v51',
          character: {
            ...baseCharacter,
            rawText: '相关人物：乔梦玉',
          },
        }}
        navigationCharacters={[baseCharacter, linkedCharacter]}
      />,
    );

    const link = screen.getByRole('link', { name: '乔梦玉' });
    expect(link).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

  });

  it('follows a duplicate term choice on a standalone character page as a client navigation', async () => {
    const linkedCharacter = {
      ...baseCharacter,
      id: 4,
      name: '苏琉璃',
      aliases: ['东极青木域'],
    } satisfies CharacterRecord;
    const mockNavigateDocumentHref = navigateDocumentHref as MockedFunction<typeof navigateDocumentHref>;
    mockNavigateDocumentHref.mockReset();
    mockRouterPush.mockReset();

    render(
      <StandaloneCharacterPage
        entry={{
          kind: 'builtin',
          version: 'v51',
          character: {
            ...baseCharacter,
            rawText: '相关：东极青木域',
          },
        }}
        navigationCharacters={[baseCharacter, linkedCharacter]}
        loreEntriesForLinks={[
          {
            id: 89,
            category: '地点',
            title: '东极青木域',
            keys: [],
          },
        ]}
      />,
    );

    fireEvent.click(screen.getByRole('link', { name: '东极青木域' }));

    const shadowRoot = document.querySelector('dao-term-popover')?.shadowRoot;
    if (!shadowRoot) throw new Error('Expected the shared term dialog');
    const popover = within(shadowRoot as unknown as HTMLElement);

    fireEvent.click(popover.getByRole('button', { name: /苏琉璃/u }));
    // The popover reports its action outside React's event system.
    await act(async () => {
      fireEvent.click(popover.getByRole('button', { name: 'Open entry' }));
    });

    expect(mockRouterPush).toHaveBeenCalledWith('/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83');
    expect(mockNavigateDocumentHref).not.toHaveBeenCalled();
  });
});

const loreGroups: LoreCategoryGroup[] = [
  {
    category: '境界体系',
    count: 2,
    entries: [
      { id: 10, title: '境界', category: '境界体系', keys: [] },
      { id: 98, title: '炼气期', category: '境界体系', keys: [] },
    ],
  },
];

const loreEntries: LoreIndexEntry[] = [
  { id: 10, title: '境界', category: '境界体系', keys: [] },
  { id: 98, title: '炼气期', category: '境界体系', keys: [] },
];

const unfilteredDirectoryProps = {
  source: builtinLoreSource('v51'),
  query: '',
  onQueryChange: () => {},
  normalizedQuery: '',
  filteredGroups: loreGroups,
  resultCount: loreEntries.length,
  totalCount: loreEntries.length,
} as const;

const loreEntry = {
  id: 10,
  title: '境界',
  category: '境界体系',
  keys: [],
  enabled: true,
  sourceComment: '境界',
  rawText: '相关人物：林若悠。相关设定：炼气期。',
  images: [],
} satisfies LoreRecord;

describe('LoreEntryPage detail route prefetching', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    mockRouterReplace.mockClear();
    window.history.replaceState(null, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('renders shell-filtered directory groups with canonical entry links', () => {
    const onQueryChange = vi.fn();
    const { rerender } = render(
      <LoreDirectory {...unfilteredDirectoryProps} onQueryChange={onQueryChange} />,
    );

    const directory = screen.getAllByRole('navigation', { name: "Lore directory" })[0];
    expect(within(directory).getByRole('link', { name: '炼气期' })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );

    const searchBox = screen.getAllByRole('searchbox', { name: "Search lore" })[0];
    fireEvent.change(searchBox, { target: { value: '炼气' } });
    expect(onQueryChange).toHaveBeenCalledWith('炼气');

    rerender(
      <LoreDirectory
        {...unfilteredDirectoryProps}
        onQueryChange={onQueryChange}
        query="炼气"
        normalizedQuery="炼气"
        filteredGroups={groupRankedLoreEntries(loreGroups, [loreEntries[1]!])}
        resultCount={1}
      />,
    );
    expect(within(directory).getByRole('link', { name: /境界体系\s*1/u })).toBeInTheDocument();
    expect(within(directory).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
    expect(within(directory).queryByRole('link', { name: '境界' })).not.toBeInTheDocument();
  });

  it('migrates mobile lore search and directory filters into the iOS shell chrome', async () => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreCategoryPage
            source={builtinLoreSource('v51')}
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    expect(within(reader).queryByLabelText('移动设定目录控制')).not.toBeInTheDocument();

    const topbar = getMobileTopbar();
    expect(within(topbar).getByRole('button', { name: "Search lore" })).toBeInTheDocument();
    // The top bar shows the current location; page content owns version and counts.
    expect(within(topbar).getByText('境界体系')).toBeInTheDocument();

    fireEvent.pointerDown(within(topbar).getByRole('button', { name: "Open filters and settings" }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: "Lore filter actions" });
    fireEvent.click(within(filterActions).getByRole('menuitem', { name: "Filters" }));
    const directorySheet = await screen.findByRole('dialog', { name: "Lore directory" });
    expect(within(directorySheet).getByRole('navigation', { name: "Lore categories" })).toBeInTheDocument();
    expect(within(directorySheet).getByRole('button', { name: /境界体系/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(directorySheet).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
  });

  it('keeps mobile lore controls out of the desktop directory component', () => {
    render(<LoreDirectory {...unfilteredDirectoryProps} />);

    expect(screen.queryByLabelText('移动设定目录控制')).not.toBeInTheDocument();
  });

  it('renders filtered lore search results in the reader panel while searching', async () => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreCategoryPage
            source={builtinLoreSource('v51')}
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    expect(within(reader).getByRole('heading', { name: '境界体系' })).toBeInTheDocument();

    const searchBox = openMobileLoreSearch();
    fireEvent.change(searchBox, { target: { value: '淬体' } });

    await waitFor(() => {
      expect(within(reader).getByRole('heading', { name: "Search results" })).toBeInTheDocument();
    });
    expect(within(reader).queryByRole('heading', { name: '境界体系' })).not.toBeInTheDocument();

    const results = within(reader).getByLabelText("Lore search results");
    expect(within(results).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
    expect(within(results).queryByRole('link', { name: '境界' })).not.toBeInTheDocument();

    await flushPendingUpdates();
  });

  it('restores lore search text from the URL when returning to a filtered page', async () => {
    window.history.replaceState(
      null,
      '',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB?q=%E6%B7%AC%E4%BD%93',
    );
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreCategoryPage
            source={builtinLoreSource('v51')}
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('淬体'));
    await waitFor(() => {
      expect(within(reader).getByRole('heading', { name: "Search results" })).toBeInTheDocument();
    });
    expect(within(reader).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
  });

  it('preserves lore search text in result links and shows detail content after entering a term', async () => {
    window.history.replaceState(
      null,
      '',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB?q=%E6%B7%AC%E4%BD%93',
    );
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    const { rerender } = render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreCategoryPage
            source={builtinLoreSource('v51')}
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    const categorySearchBox = openMobileLoreSearch();
    await waitFor(() => expect(categorySearchBox).toHaveValue('淬体'));

    const resultLink = await within(reader).findByRole('link', { name: '炼气期' });
    expect(resultLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F?q=%E6%B7%AC%E4%BD%93',
    );

    const directory = screen.getAllByRole('navigation', { name: "Lore directory" })[0];
    expect(within(directory).getByRole('link', { name: '炼气期' })).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F?q=%E6%B7%AC%E4%BD%93',
    );

    window.history.replaceState(
      null,
      '',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F?q=%E6%B7%AC%E4%BD%93',
    );
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F');
    act(() => {
      window.dispatchEvent(new PopStateEvent('popstate'));
    });

    rerender(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreEntryPage
            source={{ kind: 'builtin', version: 'v51', entry: { ...loreEntry, id: 98, title: '炼气期', rawText: '灵气淬体入门' } }}
            entries={loreEntries}
            characterLinks={[baseCharacter]}
            previousEntry={loreEntries[0]}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const entrySearchBox = within(getMobileTopbar()).getByRole('searchbox', { name: "Search lore" });
    await waitFor(() => expect(entrySearchBox).toHaveValue('淬体'));
    expect(within(reader).getByRole('heading', { name: '炼气期' })).toBeInTheDocument();
    expect(within(reader).queryByRole('heading', { name: "Search results" })).not.toBeInTheDocument();
    expect(reader.querySelector('mark')).toHaveTextContent('淬体');
  });

  it('uses the filtered search result order for neighboring lore entry links', async () => {
    const searchGroups: LoreCategoryGroup[] = [
      {
        category: '世界规则',
        count: 2,
        entries: [
          {
            id: 67,
            title: '仙界天骄大比',
            category: '世界规则',
            keys: ['赛事'],
            searchText: '仙界天骄大比\n参赛需要缴纳灵石押金',
          },
          {
            id: 88,
            title: '报名规则',
            category: '世界规则',
            keys: ['赛事'],
            searchText: '报名规则\n灵石押金退还规则',
          },
        ],
      },
      {
        category: '经济体系',
        count: 2,
        entries: [
          {
            id: 19,
            title: '玄天界灵石体系',
            category: '经济体系',
            keys: ['货币'],
            searchText: '玄天界灵石体系\n玄天界货币说明',
          },
          {
            id: 74,
            title: '突破丹药',
            category: '经济体系',
            keys: ['灵石消耗'],
            searchText: '突破丹药\n丹药价格',
          },
        ],
      },
    ];
    const currentEntry = {
      id: 67,
      title: '仙界天骄大比',
      category: '世界规则',
      keys: ['赛事'],
      enabled: true,
      sourceComment: '仙界天骄大比',
      rawText: '参赛需要缴纳灵石押金',
      images: [],
    } satisfies LoreRecord;

    window.history.replaceState(
      null,
      '',
      '/v51/lore/%E4%B8%96%E7%95%8C%E8%A7%84%E5%88%99/67-%E4%BB%99%E7%95%8C%E5%A4%A9%E9%AA%84%E5%A4%A7%E6%AF%94?q=%E7%81%B5%E7%9F%B3',
    );
    mockUsePathname.mockReturnValue('/v51/lore/%E4%B8%96%E7%95%8C%E8%A7%84%E5%88%99/67-%E4%BB%99%E7%95%8C%E5%A4%A9%E9%AA%84%E5%A4%A7%E6%AF%94');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={searchGroups}
        >
          <LoreEntryPage
            source={{ kind: 'builtin', version: 'v51', entry: currentEntry }}
            entries={searchGroups.flatMap((group) => group.entries)}
            characterLinks={[baseCharacter]}
            previousEntry={null}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('灵石'));

    const bottomNav = within(reader).getByRole('navigation', { name: "Lore entry navigation" });
    await waitFor(() => {
      expect(within(bottomNav).getByRole('link', { name: /Previous entry\s*玄天界灵石体系/u })).toHaveAttribute(
        'href',
        '/v51/lore/%E7%BB%8F%E6%B5%8E%E4%BD%93%E7%B3%BB/19-%E7%8E%84%E5%A4%A9%E7%95%8C%E7%81%B5%E7%9F%B3%E4%BD%93%E7%B3%BB?q=%E7%81%B5%E7%9F%B3',
      );
    });
    expect(within(bottomNav).getByRole('link', { name: /Next entry\s*报名规则/u })).toHaveAttribute(
      'href',
      '/v51/lore/%E4%B8%96%E7%95%8C%E8%A7%84%E5%88%99/88-%E6%8A%A5%E5%90%8D%E8%A7%84%E5%88%99?q=%E7%81%B5%E7%9F%B3',
    );
  });

  it('falls back to the search result sequence when the current lore entry is outside the results', async () => {
    const searchGroups: LoreCategoryGroup[] = [
      {
        category: '世界规则',
        count: 1,
        entries: [
          {
            id: 67,
            title: '仙界天骄大比',
            category: '世界规则',
            keys: ['赛事'],
            searchText: '仙界天骄大比\n飞升者必须参与',
          },
        ],
      },
      {
        category: '经济体系',
        count: 2,
        entries: [
          {
            id: 19,
            title: '玄天界灵石体系',
            category: '经济体系',
            keys: ['货币'],
            searchText: '玄天界灵石体系\n玄天界货币说明',
          },
          {
            id: 74,
            title: '突破丹药',
            category: '经济体系',
            keys: ['灵石消耗'],
            searchText: '突破丹药\n丹药价格',
          },
        ],
      },
    ];
    const currentEntry = {
      id: 67,
      title: '仙界天骄大比',
      category: '世界规则',
      keys: ['赛事'],
      enabled: true,
      sourceComment: '仙界天骄大比',
      rawText: '飞升者必须参与',
      images: [],
    } satisfies LoreRecord;

    window.history.replaceState(
      null,
      '',
      '/v51/lore/%E4%B8%96%E7%95%8C%E8%A7%84%E5%88%99/67-%E4%BB%99%E7%95%8C%E5%A4%A9%E9%AA%84%E5%A4%A7%E6%AF%94?q=%E7%81%B5%E7%9F%B3',
    );
    mockUsePathname.mockReturnValue('/v51/lore/%E4%B8%96%E7%95%8C%E8%A7%84%E5%88%99/67-%E4%BB%99%E7%95%8C%E5%A4%A9%E9%AA%84%E5%A4%A7%E6%AF%94');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={searchGroups}
        >
          <LoreEntryPage
            source={{ kind: 'builtin', version: 'v51', entry: currentEntry }}
            entries={searchGroups.flatMap((group) => group.entries)}
            characterLinks={[baseCharacter]}
            previousEntry={null}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText("Lore content");
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('灵石'));

    const bottomNav = within(reader).getByRole('navigation', { name: "Lore entry navigation" });
    expect(within(bottomNav).getByRole('link', { name: /Previous entry\s*突破丹药/u })).toHaveAttribute(
      'href',
      '/v51/lore/%E7%BB%8F%E6%B5%8E%E4%BD%93%E7%B3%BB/74-%E7%AA%81%E7%A0%B4%E4%B8%B9%E8%8D%AF?q=%E7%81%B5%E7%9F%B3',
    );
    expect(within(bottomNav).getByRole('link', { name: /Next entry\s*玄天界灵石体系/u })).toHaveAttribute(
      'href',
      '/v51/lore/%E7%BB%8F%E6%B5%8E%E4%BD%93%E7%B3%BB/19-%E7%8E%84%E5%A4%A9%E7%95%8C%E7%81%B5%E7%9F%B3%E4%BD%93%E7%B3%BB?q=%E7%81%B5%E7%9F%B3',
    );
  });

  it('stores lore search text in the current URL entry without changing the route filter', () => {
    window.history.replaceState(null, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          source={builtinLoreSource('v51')}
          groups={loreGroups}
        >
          <LoreCategoryPage
            source={builtinLoreSource('v51')}
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const searchBox = openMobileLoreSearch();
    fireEvent.change(searchBox, { target: { value: '淬体' } });

    expect(window.location.pathname).toBe('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');
    expect(new URLSearchParams(window.location.search).get('q')).toBe('淬体');

    fireEvent.change(searchBox, { target: { value: '' } });
    expect(new URLSearchParams(window.location.search).has('q')).toBe(false);
  });

  it('renders canonical neighboring lore links', () => {
    render(
      <LoreEntryPage
        source={{ kind: 'builtin', version: 'v51', entry: loreEntry }}
        entries={loreEntries}
        characterLinks={[baseCharacter]}
        previousEntry={loreEntries[0]}
        nextEntry={loreEntries[1]}
      />,
    );

    const bottomNav = screen.getByRole('navigation', { name: "Lore entry navigation" });
    const previousLink = within(bottomNav).getByRole('link', { name: /Previous entry\s*境界/u });
    const nextLink = within(bottomNav).getByRole('link', { name: /Next entry\s*炼气期/u });
    expect(previousLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(nextLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F');

  });

  it('renders canonical generated markdown lore and character links', () => {
    render(
      <LoreEntryPage
        source={{ kind: 'builtin', version: 'v51', entry: loreEntry }}
        entries={loreEntries}
        characterLinks={[baseCharacter]}
        previousEntry={null}
        nextEntry={null}
      />,
    );

    const characterLink = screen.getByRole('link', { name: '林若悠' });
    expect(characterLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    const loreLink = screen.getByRole('link', { name: '炼气期' });
    expect(loreLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F');

  });
});

describe('Lore catalog page detail route navigation', () => {
  const categoryEntries: LoreRecord[] = [
    {
      id: 10,
      title: '境界',
      category: '境界体系',
      keys: ['核心规则'],
      enabled: true,
      sourceComment: '境界',
      rawText: '境界说明',
      images: [],
    },
    {
      id: 98,
      title: '炼气期',
      category: '境界体系',
      keys: ['境界'],
      enabled: true,
      sourceComment: '炼气期',
      rawText: '炼气期说明',
      images: [],
    },
  ];

  it('renders canonical category and sample entry links', () => {
    render(<LoreIndexPage source={builtinLoreSource('v51')} groups={loreGroups} />);

    const categoryLink = screen.getByRole('link', { name: '境界体系' });

    expect(categoryLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    const sampleLink = screen.getByRole('link', { name: '炼气期' });
    expect(sampleLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );

  });

  it('renders canonical lore entry links from category cards', () => {
    render(
      <LoreCategoryPage
        source={builtinLoreSource('v51')}
        category="境界体系"
        entries={categoryEntries}
      />,
    );

    const entryList = screen.getByLabelText("境界体系 entries");
    const entryLink = within(entryList).getByRole('link', { name: '炼气期' });
    expect(entryLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );

  });
});
