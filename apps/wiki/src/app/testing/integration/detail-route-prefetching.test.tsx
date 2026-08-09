import { beforeEach, describe, expect, it, vi, type MockedFunction } from 'vitest';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { act } from 'react';
import type { ReactNode } from 'react';
import { MarkdownSection } from '@/modules/catalog/terms/ui';
import { LoreCatalogShell } from '@/app/composition/lore/LoreCatalogShell';
import { LoreDirectory } from '@/app/composition/lore/LoreDirectory';
import {
  LoreCategoryPage,
  LoreIndexPage,
} from '@/app/composition/lore/LoreDirectoryPages';
import { LoreEntryPage } from '@/app/composition/lore/LoreEntryPage';
import { StandaloneCharacterPage } from '@/modules/catalog/character-detail/ui';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { navigateDocumentHref } from '@daoyuan/catalog/terms/popover';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { WikiRouteHeader } from '@/app/composition/WikiRouteHeader';
import type { CharacterRecord } from '@daoyuan/catalog/character/domain';
import type { LoreCategoryGroup, LoreIndexEntry, LoreRecord } from '@daoyuan/catalog/lore/domain';

const mockUsePathname = vi.hoisted(() => vi.fn(() => '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C'));
const mockUseSearchParams = vi.hoisted(() => vi.fn(() => new URLSearchParams(window.location.search)));
const mockRouterReplace = vi.hoisted(() => vi.fn());
const loreSearchFixtures = vi.hoisted(() => {
  const entriesByRevision: Record<
    string,
    Array<{ id: number; searchText: string }>
  > = {
    '2026-07-27T00:00:00.000Z': [
      { id: 10, searchText: '境界\n境界体系\n境界说明' },
      { id: 98, searchText: '炼气期\n境界体系\n灵气淬体入门' },
    ],
    '2026-07-27T00:00:01.000Z': [
      { id: 74, searchText: '突破丹药\n丹药价格\n灵石消耗' },
      { id: 67, searchText: '仙界天骄大比\n参赛需要缴纳灵石押金' },
      { id: 88, searchText: '报名规则\n灵石押金退还规则' },
      { id: 19, searchText: '玄天界灵石体系\n玄天界货币说明' },
    ],
    '2026-07-27T00:00:02.000Z': [
      { id: 19, searchText: '玄天界灵石体系\n玄天界货币说明' },
      { id: 74, searchText: '突破丹药\n丹药价格\n灵石消耗' },
      { id: 67, searchText: '仙界天骄大比\n飞升者必须参与' },
    ],
  };

  return {
    mutate: vi.fn(),
    defaultRevision: '2026-07-27T00:00:00.000Z',
    orderedRevision: '2026-07-27T00:00:01.000Z',
    fallbackRevision: '2026-07-27T00:00:02.000Z',
    entriesByRevision,
  };
});

vi.mock('@/modules/catalog/search/client/provider', async () => {
  const actual = await vi.importActual<
    typeof import('@/modules/catalog/search/client/provider')
  >('@/modules/catalog/search/client/provider');
  const { matchCatalogSearchDocumentsSubstring } =
    await import('@daoyuan/catalog/search/substring');
  const { createSubstringSearchProvider } = await import('@daoyuan/search/substring');
  return {
    ...actual,
    // Stub only the resource-loading boundary: serve fixture documents to
    // the real substring search and ranking logic.
    getWikiCatalogSearchProvider: (
      identity: { generatedAt: string },
    ) => {
      const documents = (
        loreSearchFixtures.entriesByRevision[identity.generatedAt] ?? []
      ).map((entry) => {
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

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ replace: mockRouterReplace }),
  useSearchParams: () => mockUseSearchParams(),
}); });

vi.mock('@daoyuan/catalog/terms/popover', async () => {
  const actual = await vi.importActual<typeof import('@daoyuan/catalog/terms/popover')>(
    '@daoyuan/catalog/terms/popover',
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
      prefetch,
      children,
      ...props
    }: {
      href: string;
      prefetch?: boolean | null;
      children?: ReactNode;
    }) => React.createElement('a', {
      href,
      'data-next-link': 'true',
      ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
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
    <MobileShell tabs={[]} title="设定集" linkComponent={TestLink}>
      {children}
    </MobileShell>
  );
}

function getMobileTopbar(): HTMLElement {
  const topbar = document.querySelector('.c-mobile-topbar');
  if (!topbar) throw new Error('Expected the iOS mobile top bar');
  return topbar as HTMLElement;
}

function openMobileLoreSearch(): HTMLElement {
  fireEvent.click(within(getMobileTopbar()).getByRole('button', { name: '搜索设定' }));
  return within(getMobileTopbar()).getByRole('searchbox', { name: '搜索设定' });
}

describe('MarkdownSection detail route prefetching', () => {
  it('prefetches generated character detail links only after user intent', () => {
    render(
      <MarkdownSection
        value="相关人物：乔梦玉"
        characterNames={[]}
        excludeNames={[]}
        characterLinks={[
          {
            terms: ['乔梦玉'],
            href: '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
          },
        ]}
      />,
    );

    const link = screen.getByRole('link', { name: '乔梦玉' });

    expect(link).toHaveAttribute('data-prefetch', 'false');
    expect(link).toHaveAttribute('data-next-link', 'true');

    fireEvent.mouseEnter(link);

    expect(link).toHaveAttribute('data-prefetch', 'null');
  });

  it('prefetches generated lore detail links only after user intent', () => {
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

    expect(link).toHaveAttribute('data-prefetch', 'false');

    fireEvent.focus(link);

    expect(link).toHaveAttribute('data-prefetch', 'null');
  });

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
    expect(link).toHaveClass('c-character-link');
    expect(link).not.toHaveClass('c-lore-link');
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
    expect(link).toHaveClass('c-lore-link');

    fireEvent.click(link);

    const popover = document.querySelector<HTMLElement>('dao-term-popover');
    expect(popover).not.toBeNull();
    expect(popover?.shadowRoot?.querySelector('[data-term-popover-title]')?.textContent).toBe('东极青木域');
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
    expect(onNavigateCharacterLink).not.toHaveBeenCalled();

    Array.from(popover?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? [])
      .find((button) => button.textContent?.includes('苏琉璃'))
      ?.click();
    expect(popover?.shadowRoot?.querySelector('[data-term-popover-title]')?.textContent).toBe('苏琉璃');

    popover?.shadowRoot?.querySelector<HTMLButtonElement>('[data-open-record]')?.click();

    expect(onNavigateCharacterLink).toHaveBeenCalledWith(characterLink, '东极青木域');
    expect(onNavigateLoreLink).not.toHaveBeenCalled();
  });

  it('renders lore links with the lore link treatment', () => {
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
    expect(link).toHaveClass('c-lore-link');
  });

  it('can render generated term links as document links for standalone detail pages', () => {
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
    expect(characterLink).not.toHaveAttribute('data-next-link');

    const loreLink = screen.getByRole('link', { name: '境界' });
    expect(loreLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    expect(loreLink).not.toHaveAttribute('data-next-link');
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

    const popover = document.querySelector<HTMLElement>('dao-term-popover');
    expect(popover).not.toBeNull();

    Array.from(popover?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? [])
      .find((button) => button.textContent?.includes('苏琉璃'))
      ?.click();
    popover?.shadowRoot?.querySelector<HTMLButtonElement>('[data-open-record]')?.click();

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
  portraits: {
    default: [],
    female: [],
    special: [],
  },
} satisfies CharacterRecord;

describe('StandaloneCharacterPage detail route navigation', () => {
  it('prefetches fixed header links and breadcrumbs only after intent', () => {
    mockUsePathname.mockReturnValue('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    render(<WikiRouteHeader version="v51" section="character" />);

    expect(screen.queryByRole('link', { name: '主页' })).not.toBeInTheDocument();

    for (const linkName of ['人物列表', '设定集', '气运库', 'Changelog']) {
      const link = screen.getByRole('link', { name: linkName });
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    const fortunesLink = screen.getByRole('link', { name: '气运库' });
    fireEvent.mouseEnter(fortunesLink);
    expect(fortunesLink).toHaveAttribute('data-prefetch', 'true');
    expect(screen.getByRole('link', { name: '设定集' }))
      .toHaveAttribute('data-prefetch', 'false');

    fireEvent.mouseLeave(fortunesLink);
    expect(fortunesLink).toHaveAttribute('data-prefetch', 'false');

    expect(screen.getByRole('link', { name: '人物列表' }))
      .toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '设定集' }))
      .not.toHaveAttribute('aria-current');

    expect(screen.getByRole('link', { name: '创意工坊' })).toHaveAttribute(
      'href',
      '/workshop',
    );
    expect(screen.getByRole('link', { name: '创意工坊' }))
      .not.toHaveAttribute('data-next-link');

    const breadcrumbLink = screen.getByRole('link', { name: '角色' });
    expect(breadcrumbLink).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(breadcrumbLink);
    expect(breadcrumbLink).toHaveAttribute('data-prefetch', 'null');

    expect(screen.getByText('林若悠')).toBeInTheDocument();
  });

  it('uses document navigation for neighboring character detail links', () => {
    const previousCharacter = { ...baseCharacter, id: 2, name: '乔梦玉' } satisfies CharacterRecord;
    const nextCharacter = { ...baseCharacter, id: 3, name: '苏明月' } satisfies CharacterRecord;

    render(
      <StandaloneCharacterPage
        character={baseCharacter}
        version="v51"
        navigationCharacters={[previousCharacter, baseCharacter, nextCharacter]}
      />,
    );

    const bottomNav = screen.getByRole('navigation', { name: '人物导航' });

    expect(within(bottomNav).getByRole('link', { name: /上一位\s*乔梦玉/u })).not.toHaveAttribute('data-next-link');
    expect(within(bottomNav).getByRole('link', { name: /下一位\s*苏明月/u })).not.toHaveAttribute('data-next-link');
  });

  it('uses document navigation for generated markdown character links', () => {
    const linkedCharacter = { ...baseCharacter, id: 2, name: '乔梦玉' } satisfies CharacterRecord;

    render(
      <StandaloneCharacterPage
        character={{
          ...baseCharacter,
          rawText: '相关人物：乔梦玉',
        }}
        version="v51"
        navigationCharacters={[baseCharacter, linkedCharacter]}
      />,
    );

    const markdown = document.querySelector('.c-markdown-body');
    if (!markdown) throw new Error('Expected markdown body');

    const link = within(markdown as HTMLElement).getByRole('link', { name: '乔梦玉' });
    expect(link).toHaveAttribute('href', '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');
    expect(link).not.toHaveAttribute('data-next-link');
  });

  it('opens the shared popover for duplicate terms on standalone character pages', () => {
    const linkedCharacter = {
      ...baseCharacter,
      id: 4,
      name: '苏琉璃',
      aliases: ['东极青木域'],
    } satisfies CharacterRecord;
    const mockNavigateDocumentHref = navigateDocumentHref as MockedFunction<typeof navigateDocumentHref>;
    mockNavigateDocumentHref.mockReset();

    render(
      <StandaloneCharacterPage
        character={{
          ...baseCharacter,
          rawText: '相关：东极青木域',
        }}
        version="v51"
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

    const popover = document.querySelector<HTMLElement>('dao-term-popover');
    expect(popover).not.toBeNull();

    Array.from(popover?.shadowRoot?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? [])
      .find((button) => button.textContent?.includes('苏琉璃'))
      ?.click();
    popover?.shadowRoot?.querySelector<HTMLButtonElement>('[data-open-record]')?.click();

    expect(mockNavigateDocumentHref).toHaveBeenCalledWith('/v51/characters/%E8%8B%8F%E7%90%89%E7%92%83');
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

const loreEntry = {
  id: 10,
  title: '境界',
  category: '境界体系',
  keys: [],
  enabled: true,
  sourceComment: '境界',
  rawText: '相关人物：林若悠。相关设定：炼气期。',
} satisfies LoreRecord;

describe('LoreEntryPage detail route prefetching', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
    mockRouterReplace.mockClear();
    window.history.replaceState(null, '', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/10-%E5%A2%83%E7%95%8C');
  });

  it('prefetches fixed directory overview links only after user intent', () => {
    render(<LoreDirectory version="v51" groups={loreGroups} />);

    const directory = screen.getAllByRole('navigation', { name: '设定目录' })[0];
    const overviewLink = within(directory).getByRole('link', { name: '设定集总览' });
    const categoryLink = within(directory).getByRole('link', { name: /境界体系\s*2/u });

    expect(overviewLink).toHaveAttribute('data-next-link', 'true');
    expect(overviewLink).toHaveAttribute('data-prefetch', 'false');
    expect(categoryLink).toHaveAttribute('data-next-link', 'true');
    expect(categoryLink).toHaveAttribute('data-prefetch', 'false');

    fireEvent.focus(categoryLink);
    expect(categoryLink).toHaveAttribute('data-prefetch', 'null');
  });

  it('uses document navigation for dense directory entry links', () => {
    render(<LoreDirectory version="v51" groups={loreGroups} />);

    const directory = screen.getAllByRole('navigation', { name: '设定目录' })[0];
    const directoryEntryLink = within(directory).getByRole('link', { name: '炼气期' });
    expect(directoryEntryLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );
    expect(directoryEntryLink).not.toHaveAttribute('data-next-link');
    expect(directoryEntryLink).not.toHaveAttribute('data-prefetch');
  });

  it('filters a standalone directory by its local index fields', () => {
    render(<LoreDirectory version="v51" groups={loreGroups} />);

    const searchBox = screen.getAllByRole('searchbox', { name: '搜索设定' })[0];
    fireEvent.change(searchBox, { target: { value: '炼气' } });

    const directory = screen.getAllByRole('navigation', { name: '设定目录' })[0];
    expect(within(directory).getByRole('link', { name: /境界体系\s*1/u })).toBeInTheDocument();
    expect(within(directory).getByRole('link', { name: '炼气期' })).toBeInTheDocument();
    expect(within(directory).queryByRole('link', { name: '境界' })).not.toBeInTheDocument();
  });

  it('migrates mobile lore search and directory filters into the iOS shell chrome', async () => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    const { container } = render(
      <TestMobileShell>
        <LoreCatalogShell
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreCategoryPage
            version="v51"
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    expect(within(reader).queryByLabelText('移动设定目录控制')).not.toBeInTheDocument();
    expect(container.querySelector('.c-lore-page__mobile-controls')).not.toBeInTheDocument();

    const topbar = getMobileTopbar();
    expect(within(topbar).getByRole('button', { name: '搜索设定' })).toBeInTheDocument();
    // 顶栏只呈现当前位置,版本与数量留在页面内容中
    expect(within(topbar).getByText('境界体系')).toBeInTheDocument();
    expect(topbar.querySelector('.c-mobile-topbar__subtitle')).toBeNull();

    fireEvent.pointerDown(within(topbar).getByRole('button', { name: '打开筛选与设置菜单' }), { button: 0, ctrlKey: false });
    const filterActions = await screen.findByRole('group', { name: '设定筛选操作' });
    fireEvent.click(within(filterActions).getByRole('button', { name: '筛选' }));
    const directorySheet = await screen.findByRole('dialog', { name: '设定目录' });
    expect(within(directorySheet).getByRole('navigation', { name: '设定目录' })).toBeInTheDocument();
  });

  it('keeps mobile lore controls out of the desktop directory component', () => {
    const { container } = render(<LoreDirectory version="v51" groups={loreGroups} />);

    expect(screen.queryByLabelText('移动设定目录控制')).not.toBeInTheDocument();
    expect(container.querySelector('.c-lore-page__mobile-controls')).not.toBeInTheDocument();
    expect(container.querySelector('.c-lore-directory--mobile .c-lore-directory__search')).not.toBeInTheDocument();
  });

  it('renders filtered lore search results in the reader panel while searching', async () => {
    mockUsePathname.mockReturnValue('/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB');

    render(
      <TestMobileShell>
        <LoreCatalogShell
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreCategoryPage
            version="v51"
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    expect(within(reader).getByRole('heading', { name: '境界体系' })).toBeInTheDocument();

    const searchBox = openMobileLoreSearch();
    fireEvent.change(searchBox, { target: { value: '淬体' } });

    await waitFor(() => {
      expect(within(reader).getByRole('heading', { name: '搜索结果' })).toBeInTheDocument();
    });
    expect(within(reader).queryByRole('heading', { name: '境界体系' })).not.toBeInTheDocument();

    const results = within(reader).getByLabelText('设定搜索结果');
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
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreCategoryPage
            version="v51"
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('淬体'));
    expect(within(reader).getByRole('heading', { name: '搜索结果' })).toBeInTheDocument();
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
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreCategoryPage
            version="v51"
            category="境界体系"
            entries={[loreEntry]}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    const categorySearchBox = openMobileLoreSearch();
    await waitFor(() => expect(categorySearchBox).toHaveValue('淬体'));

    const resultLink = within(reader).getByRole('link', { name: '炼气期' });
    expect(resultLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F?q=%E6%B7%AC%E4%BD%93',
    );
    expect(resultLink).not.toHaveAttribute('data-next-link');
    const directory = screen.getAllByRole('navigation', { name: '设定目录' })[0];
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
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreEntryPage
            version="v51"
            entries={loreEntries}
            characterLinks={[baseCharacter]}
            entry={{ ...loreEntry, id: 98, title: '炼气期', rawText: '灵气淬体入门' }}
            previousEntry={loreEntries[0]}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const entrySearchBox = within(getMobileTopbar()).getByRole('searchbox', { name: '搜索设定' });
    await waitFor(() => expect(entrySearchBox).toHaveValue('淬体'));
    expect(within(reader).getByRole('heading', { name: '炼气期' })).toBeInTheDocument();
    expect(within(reader).queryByRole('heading', { name: '搜索结果' })).not.toBeInTheDocument();
    expect(reader.querySelector('.c-search-highlight')).toHaveTextContent('淬体');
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
          version="v51"
          generatedAt={loreSearchFixtures.orderedRevision}
          groups={searchGroups}
        >
          <LoreEntryPage
            version="v51"
            entries={searchGroups.flatMap((group) => group.entries)}
            characterLinks={[baseCharacter]}
            entry={currentEntry}
            previousEntry={null}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('灵石'));

    const bottomNav = within(reader).getByRole('navigation', { name: '词条导航' });
    await waitFor(() => {
      expect(within(bottomNav).getByRole('link', { name: /上一条\s*玄天界灵石体系/u })).toHaveAttribute(
        'href',
        '/v51/lore/%E7%BB%8F%E6%B5%8E%E4%BD%93%E7%B3%BB/19-%E7%8E%84%E5%A4%A9%E7%95%8C%E7%81%B5%E7%9F%B3%E4%BD%93%E7%B3%BB?q=%E7%81%B5%E7%9F%B3',
      );
    });
    expect(within(bottomNav).getByRole('link', { name: /下一条\s*报名规则/u })).toHaveAttribute(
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
          version="v51"
          generatedAt={loreSearchFixtures.fallbackRevision}
          groups={searchGroups}
        >
          <LoreEntryPage
            version="v51"
            entries={searchGroups.flatMap((group) => group.entries)}
            characterLinks={[baseCharacter]}
            entry={currentEntry}
            previousEntry={null}
            nextEntry={null}
          />
        </LoreCatalogShell>
      </TestMobileShell>,
    );

    const reader = screen.getByLabelText('设定正文');
    const searchBox = openMobileLoreSearch();
    await waitFor(() => expect(searchBox).toHaveValue('灵石'));

    const bottomNav = within(reader).getByRole('navigation', { name: '词条导航' });
    expect(within(bottomNav).getByRole('link', { name: /上一条\s*突破丹药/u })).toHaveAttribute(
      'href',
      '/v51/lore/%E7%BB%8F%E6%B5%8E%E4%BD%93%E7%B3%BB/74-%E7%AA%81%E7%A0%B4%E4%B8%B9%E8%8D%AF?q=%E7%81%B5%E7%9F%B3',
    );
    expect(within(bottomNav).getByRole('link', { name: /下一条\s*玄天界灵石体系/u })).toHaveAttribute(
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
          version="v51"
          generatedAt={loreSearchFixtures.defaultRevision}
          groups={loreGroups}
        >
          <LoreCategoryPage
            version="v51"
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

  it('uses document navigation for neighboring lore entry links', () => {
    render(
      <LoreEntryPage
        version="v51"
        entries={loreEntries}
        characterLinks={[baseCharacter]}
        entry={loreEntry}
        previousEntry={loreEntries[0]}
        nextEntry={loreEntries[1]}
      />,
    );

    const bottomNav = screen.getByRole('navigation', { name: '词条导航' });
    const previousLink = within(bottomNav).getByRole('link', { name: /上一条\s*境界/u });
    const nextLink = within(bottomNav).getByRole('link', { name: /下一条\s*炼气期/u });

    expect(previousLink).not.toHaveAttribute('data-next-link');
    expect(previousLink).not.toHaveAttribute('data-prefetch');
    expect(nextLink).not.toHaveAttribute('data-next-link');
    expect(nextLink).not.toHaveAttribute('data-prefetch');
  });

  it('uses document navigation for generated markdown lore and character links', () => {
    render(
      <LoreEntryPage
        version="v51"
        entries={loreEntries}
        characterLinks={[baseCharacter]}
        entry={loreEntry}
        previousEntry={null}
        nextEntry={null}
      />,
    );

    const markdown = document.querySelector('.c-markdown-body');
    if (!markdown) throw new Error('Expected markdown body');

    const characterLink = within(markdown as HTMLElement).getByRole('link', { name: '林若悠' });
    expect(characterLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    expect(characterLink).not.toHaveAttribute('data-next-link');

    const loreLink = within(markdown as HTMLElement).getByRole('link', { name: '炼气期' });
    expect(loreLink).toHaveAttribute('href', '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F');
    expect(loreLink).not.toHaveAttribute('data-next-link');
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
    },
    {
      id: 98,
      title: '炼气期',
      category: '境界体系',
      keys: ['境界'],
      enabled: true,
      sourceComment: '炼气期',
      rawText: '炼气期说明',
    },
  ];

  it('prefetches category links while using document navigation for lore entry samples', () => {
    render(<LoreIndexPage version="v51" groups={loreGroups} />);

    const categoryLink = screen.getByRole('link', { name: '境界体系' });
    expect(categoryLink).toHaveAttribute('data-next-link', 'true');
    expect(categoryLink).toHaveAttribute('data-prefetch', 'false');
    fireEvent.mouseEnter(categoryLink);
    expect(categoryLink).toHaveAttribute('data-prefetch', 'null');

    const sampleList = document.querySelector('.c-lore-category-card__samples');
    if (!sampleList) throw new Error('Expected lore category samples');

    const sampleLink = within(sampleList as HTMLElement).getByRole('link', { name: '炼气期' });
    expect(sampleLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );
    expect(sampleLink).not.toHaveAttribute('data-next-link');
    expect(sampleLink).not.toHaveAttribute('data-prefetch');
  });

  it('uses document navigation for lore entry cards from category pages', () => {
    render(
      <LoreCategoryPage
        version="v51"
        category="境界体系"
        entries={categoryEntries}
      />,
    );

    const entryList = screen.getByLabelText('境界体系 词条');
    const entryLink = within(entryList).getByRole('link', { name: '炼气期' });
    expect(entryLink).toHaveAttribute(
      'href',
      '/v51/lore/%E5%A2%83%E7%95%8C%E4%BD%93%E7%B3%BB/98-%E7%82%BC%E6%B0%94%E6%9C%9F',
    );
    expect(entryLink).not.toHaveAttribute('data-next-link');
    expect(entryLink).not.toHaveAttribute('data-prefetch');
  });
});
