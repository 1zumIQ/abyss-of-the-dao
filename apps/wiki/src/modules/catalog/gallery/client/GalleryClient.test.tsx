import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { REVEAL_STATE_CLASS } from '@daoyuan/ui/reveal';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import {
  PORTRAIT_STORAGE_KEY,
  portraitStorageCodec,
} from '@/modules/catalog/preferences/domain';
import { GalleryClient } from './GalleryClient';
import { GalleryClientProvider } from './gallery-client-context';
import { ModalInteractionProvider, useModalInteraction } from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { resetPrefetchedRoutes } from '@/modules/catalog/modal/client';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import { ApplauseStore } from '@/modules/catalog/applause/client/client-store';
import { ApplauseProvider } from '@/modules/catalog/applause/client/ApplauseProvider';
import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain/periods';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain/registry';
import { ToastProvider, useToast } from '@/shared/ui';
import type {
  GalleryCharacter,
  GalleryData,
  GalleryFeaturedRow,
  GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import type {
  AlternatePortraitVariant,
  PortraitPreferences,
} from '@/modules/catalog/preferences/domain';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';

const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const pendingMainNavigationHref = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));
const nextSearchParamsOverride = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));
const LATEST_RANKINGS_HREF = '/applause/rankings/weekly/2026-W31' as const;
const gallerySearchStateOverride = vi.hoisted(() => ({
  current: null as null | {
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

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(
    nextSearchParamsOverride.current ?? window.location.search,
  ),
}); });

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  const LinkHrefContext = React.createContext<string | undefined>(undefined);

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
    }) => React.createElement(
      LinkHrefContext.Provider,
      { value: href },
      React.createElement('a', {
        href,
        'data-next-link': 'true',
        ...(prefetch === undefined ? {} : { 'data-prefetch': String(prefetch) }),
        ...props,
      }, children),
    ),
    useLinkStatus: () => ({
      pending: React.useContext(LinkHrefContext) === pendingMainNavigationHref.current,
    }),
  };
});

vi.mock('../ui/FilterPanel', () => ({
  FilterPanel: ({
    query,
    onQueryChange,
    resultCount,
    totalCount,
    resultStatusLabel,
    portraitPreferences,
    onPortraitPreferenceChange,
    hasFemalePortraits,
    hasSpecialPortraits,
    orderMode,
    rankingState,
    onOrderModeChange,
    onResetFilters,
    isCollapsed,
    onCollapsedChange,
  }: {
    query: string;
    onQueryChange: (value: string) => void;
    resultCount: number;
    totalCount: number;
    resultStatusLabel?: string;
    portraitPreferences: PortraitPreferences;
    onPortraitPreferenceChange: (variant: AlternatePortraitVariant, enabled: boolean) => void;
    hasFemalePortraits: boolean;
    hasSpecialPortraits: boolean;
    orderMode: GalleryOrderMode;
    rankingState: string;
    onOrderModeChange: (value: GalleryOrderMode) => void;
    onResetFilters: () => void;
    isCollapsed: boolean;
    onCollapsedChange: (value: boolean) => void;
  }) => (
    <div
      data-testid="filter-panel"
      data-query={query}
      data-result-count={resultCount}
      data-total-count={totalCount}
      data-result-status={resultStatusLabel}
      data-ranking-state={rankingState}
      data-order-mode={orderMode}
    >
      <input
        aria-label="gallery search"
        value={query}
        onChange={(event) => onQueryChange(event.currentTarget.value)}
      />
      <button
        type="button"
        data-testid="portrait-default-toggle"
        aria-pressed={portraitPreferences.female}
        disabled={!hasFemalePortraits}
        onClick={() => onPortraitPreferenceChange('female', !portraitPreferences.female)}
      >
        ♂
      </button>
      <button
        type="button"
        data-testid="portrait-special-toggle"
        aria-pressed={portraitPreferences.special}
        disabled={!hasSpecialPortraits}
        onClick={() => onPortraitPreferenceChange('special', !portraitPreferences.special)}
      >
        特
      </button>
      <div role="group" aria-label="人物排序方式">
        <button
          type="button"
          aria-label="传统"
          aria-pressed={orderMode === 'legacy'}
          onClick={() => onOrderModeChange('legacy')}
        >
          传统
        </button>
        <button
          type="button"
          aria-label="随机"
          aria-pressed={orderMode === 'discovery'}
          onClick={() => onOrderModeChange('discovery')}
        >
          随机
        </button>
        <button
          type="button"
          aria-label="周榜"
          aria-pressed={orderMode === 'ranked'}
          onClick={() => onOrderModeChange('ranked')}
        >
          周榜
        </button>
      </div>
      <button id="toolbar-favorites-only" type="button">收藏</button>
      <button type="button" onClick={onResetFilters}>reset filters</button>
      <button
        type="button"
        aria-label={isCollapsed ? '展开筛选栏' : '收起筛选栏'}
        aria-expanded={!isCollapsed}
        onClick={() => onCollapsedChange(!isCollapsed)}
      >
        {isCollapsed ? '筛选' : '收起'}
      </button>
    </div>
  ),
}));

vi.mock('../ui/VersionControl', () => ({
  VersionControl: ({ version }: { version: string }) => (
    <div data-testid="version-control" data-version={version} />
  ),
}));

vi.mock('../ui/VirtualizedCharacterGrid', () => ({
  VirtualizedCharacterGrid: ({
    characters,
    portraitPreferences,
    freezeMeasurements,
    featuredRow,
    onColumnCountChange,
    getRouteTarget,
    onOpen,
  }: {
    characters: GalleryCharacter[];
    portraitPreferences: PortraitPreferences;
    freezeMeasurements?: boolean;
    featuredRow?: GalleryFeaturedRow;
    onColumnCountChange?: (columns: number) => void;
    getRouteTarget?: (character: GalleryCharacter) => { href: string; displayPath?: string };
    onOpen: (character: GalleryCharacter) => void;
  }) => (
    <ul
      data-testid="character-grid"
      data-portrait-variant={[
        portraitPreferences.female ? 'female' : '',
        portraitPreferences.special ? 'special' : '',
      ].filter(Boolean).join('+') || 'male'}
      data-freeze-measurements={freezeMeasurements ? 'true' : 'false'}
      data-featured-state={featuredRow?.state ?? 'hidden'}
      data-featured-count={featuredRow?.state === 'ready' ? featuredRow.count : undefined}
      data-featured-source={featuredRow?.state === 'ready' ? featuredRow.source : undefined}
    >
      <li>
        <button type="button" data-testid="measure-grid-2" onClick={() => onColumnCountChange?.(2)}>
          measure two columns
        </button>
      </li>
      {characters.map((character) => (
        <li key={character.id}>
          <button
            type="button"
            data-testid={`open-${character.name}`}
            data-href={getRouteTarget?.(character).href}
            data-display-path={getRouteTarget?.(character).displayPath}
            onClick={() => onOpen(character)}
          >
            {character.name}
          </button>
        </li>
      ))}
    </ul>
  ),
}));

const lin = {
  id: 2,
  name: '林若悠',
  aliases: ['玉灵宫圣女'],
  affiliation: '玉灵宫',
  gender: '女',
  world: '仙界',
  realm: '玄仙初期',
  realmTier: '玄仙境',
  portrait: {
    url: 'lin.webp',
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  cardSummary: '玉灵宫圣女 · 空明幻体',
} satisfies GalleryCharacter;

const qiao = {
  ...lin,
  id: 251,
  name: '乔梦玉',
  aliases: ['阵天宗宗主'],
  affiliation: '阵天宗',
  gender: '男',
  world: '玄天界',
  realm: '化神期',
  realmTier: '化神期',
  portrait: {
    url: 'qiao.webp',
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  specialPortrait: {
    url: 'qiao-special.webp',
    width: 900,
    height: 1200,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  cardSummary: '阵天宗宗主',
} satisfies GalleryCharacter;

const han = {
  ...qiao,
  id: 139,
  name: '韩立',
  aliases: [],
  gender: '男',
  affiliation: '阵天宗',
  portrait: {
    url: 'han-male.webp',
    width: 900,
    height: 1300,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  femalePortrait: {
    url: 'han-female.webp',
    width: 900,
    height: 1300,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  specialPortrait: {
    url: 'han-special.webp',
    width: 900,
    height: 1300,
    blurDataURL: 'data:image/webp;base64,UklGRg==',
  },
  cardSummary: '',
} satisfies GalleryCharacter;

const GALLERY_GENERATED_AT = '2026-07-27T00:00:00.000Z';

vi.mock('./use-gallery-search-index', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  return {
    useGallerySearchIndex: ({
      expectedCharacterIds,
      query,
      enabled,
    }: {
      expectedCharacterIds: readonly number[];
      query: string;
      enabled: boolean;
    }) => {
      const promise = React.useRef<Promise<unknown> | null>(null);
      const [attempt, setAttempt] = React.useState(0);
      const [state, setState] = React.useState<
        | { status: 'idle' | 'loading' }
        | { status: 'error'; recoverable: boolean }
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
          }
      >({ status: 'idle' });
      const load = React.useCallback(() => {
        promise.current ??= fetch('test:gallery-search').then(async (response) => {
          if (!response.ok) throw new Error('search unavailable');
          const value = await response.json() as {
            entries: Array<{ id: number; searchText: string }>;
          };
          if (
            value.entries.length !== expectedCharacterIds.length
            || value.entries.some(({ id }) => !expectedCharacterIds.includes(id))
          ) throw new TypeError('invalid search closure');
          return value.entries;
        });
        return promise.current;
      }, [expectedCharacterIds]);
      React.useEffect(() => {
        if (!enabled) {
          setState({ status: 'idle' });
          return;
        }
        let current = true;
        setState((current) => current.status === 'ready'
          ? { ...current, isUpdating: true }
          : { status: 'loading' });
        void load().then((value) => {
          if (!current) return;
          const normalized = query.trim().toLocaleLowerCase('zh-CN');
          const entries = value as Array<{ id: number; searchText: string }>;
          setState({
            status: 'ready',
            provider: 'substring',
            isUpdating: false,
            hits: entries
              .filter(({ searchText }) => (
                searchText.toLocaleLowerCase('zh-CN').includes(normalized)
              ))
              .map(({ id }) => ({
                key: `character:${id}`,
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
        state: gallerySearchStateOverride.current ?? state,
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
const data = {
  sourceVersion: 'v51',
  generatedAt: GALLERY_GENERATED_AT,
  characters: [lin, qiao, han],
} satisfies GalleryData;

function gallerySearchText(character: GalleryCharacter): string {
  return [
    character.name,
    ...character.aliases,
    character.affiliation,
    ...(character.affiliations ?? []),
    character.world,
    character.realm,
    character.realmTier,
    character.cardSummary,
    character.id === lin.id ? '相关人物 乔梦玉' : '',
  ].filter(Boolean).join(' ');
}

function gallerySearchIndexResponse(
  initialData: GalleryData,
  searchTextOverrides: ReadonlyMap<number, string> = new Map(),
): Response {
  return new Response(JSON.stringify({
    sourceVersion: initialData.sourceVersion,
    generatedAt: initialData.generatedAt,
    entries: initialData.characters.map((character) => ({
      id: character.id,
      searchText: searchTextOverrides.get(character.id)
        ?? gallerySearchText(character),
    })),
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function stubGallerySearchIndex(
  initialData: GalleryData = data,
  searchTextOverrides?: ReadonlyMap<number, string>,
) {
  const fetchMock = vi.fn(async () => (
    gallerySearchIndexResponse(initialData, searchTextOverrides)
  ));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function ModalSequenceProbe() {
  const { state } = useModalInteraction();
  return (
    <output
      data-testid="modal-sequence"
      data-sequence={state.characterSequenceEntries.map((entry) => entry.name).join('|')}
    />
  );
}

function GalleryApplauseProvider({
  children,
  store,
}: {
  children: ReactNode;
  store: ApplauseStore;
}) {
  const { showToast } = useToast();
  return (
    <ApplauseProvider
      store={store}
      enableLifecycle={false}
      onNotice={(message) => showToast(message)}
    >
      {children}
    </ApplauseProvider>
  );
}

function renderGallery(
  backgroundSearch?: string,
  applauseStore?: ApplauseStore,
  initialData: GalleryData = data,
) {
  const gallery = (
    <UserPreferencesProvider initialVersion="v51">
      <ModalInteractionProvider
        initialState={{
          variant: 'gallery',
          backgroundSearch,
          characterSequenceVersion: 'v51',
          characterSequenceEntries: [],
        }}
      >
        <RouteModalCoordinatorProvider>
          <GalleryClientProvider dependencies={{
            openSettings: vi.fn(),
            consumePendingModalTarget: () => undefined,
            resolveFortuneIndexPath: fortuneIndexPath,
            resolveLoreIndexPath: loreIndexPath,
          }}>
            <GalleryClient
              initialData={initialData}
              initialVersion="v51"
              rankingsHref={LATEST_RANKINGS_HREF}
            />
            <ModalSequenceProbe />
          </GalleryClientProvider>
        </RouteModalCoordinatorProvider>
      </ModalInteractionProvider>
    </UserPreferencesProvider>
  );
  return render(
    <WikiCatalogDataProvider>
      <NuqsAdapter>
        <ToastProvider>
          {applauseStore ? (
            <GalleryApplauseProvider store={applauseStore}>{gallery}</GalleryApplauseProvider>
          ) : gallery}
        </ToastProvider>
      </NuqsAdapter>
    </WikiCatalogDataProvider>,
  );
}

const APPLAUSE_TEST_NOW = Date.parse('2026-07-10T12:00:00.000Z');

function createTestApplauseStore(
  activeFetch: typeof fetch,
  now = APPLAUSE_TEST_NOW,
): ApplauseStore {
  return new ApplauseStore({
    fetch: activeFetch,
    wallNow: () => now,
    monoNow: () => 0,
    setTimeout: (callback, delayMs) => globalThis.setTimeout(callback, delayMs),
    clearTimeout: (timer) => globalThis.clearTimeout(timer),
  });
}

function createWeeklyRankingStore(
  counts: ReadonlyMap<number, number>,
  now = APPLAUSE_TEST_NOW,
  authorityOffsetMs = 0,
): ApplauseStore {
  const asOf = now + authorityOffsetMs;
  const weekId = getBeijingPeriods(new Date(asOf)).week;
  const body = {
    schemaVersion: 1,
    asOf: new Date(asOf).toISOString(),
    timezone: 'Asia/Shanghai',
    periods: { week: weekId },
    characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
      characterId: character.characterId,
      week: counts.get(character.characterId) ?? 0,
    })),
  };
  return createTestApplauseStore(vi.fn(async () => new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      Date: new Date(now).toUTCString(),
    },
  })) as typeof fetch, now);
}

function featuredGalleryData(characterIds: readonly number[]): GalleryData {
  return {
    ...data,
    featuredTop: {
      state: 'ready',
      source: 'previous',
      weekId: getBeijingPeriods(new Date(APPLAUSE_TEST_NOW)).week,
      characters: characterIds.map((characterId) => ({ characterId, week: 0 })),
    },
  };
}

describe('GalleryClient', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    pendingMainNavigationHref.current = undefined;
    nextSearchParamsOverride.current = undefined;
    gallerySearchStateOverride.current = null;
    resetPrefetchedRoutes();
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    stubGallerySearchIndex();
  });

  afterEach(() => {
    if (vi.isFakeTimers()) {
      vi.clearAllTimers();
      vi.useRealTimers();
    }
    vi.unstubAllGlobals();
  });

  it('keeps the current search while hiding and restoring the desktop filters', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.type(screen.getByRole('textbox', { name: 'gallery search' }), '林');
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });

    const collapseButton = screen.getByRole('button', { name: '收起筛选栏' });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);

    const expandButton = screen.getByRole('button', { name: '展开筛选栏' });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');

    await user.click(expandButton);
    expect(screen.getByRole('button', { name: '收起筛选栏' })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
  });

  it('keeps filtering from preserved modal background search on canonical detail URLs', async () => {
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97');
    // The modal route session commits its navigation depth on the next
    // microtask; let that settle inside act.
    await flushPendingUpdates();

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-result-count', '1');
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-total-count', '3');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
  });

  it('keeps completed character results visible while the next query updates', async () => {
    window.history.replaceState({}, '', '/v51?q=%E4%B8%8B%E4%B8%80%E6%9D%A1%E6%9F%A5%E8%AF%A2');
    gallerySearchStateOverride.current = {
      status: 'ready',
      provider: 'substring',
      isUpdating: true,
      hits: [{
        key: `character:${qiao.id}`,
        matchTier: 1,
        score: 0,
        provider: 'substring',
      }],
    };

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute(
        'data-result-status',
        '人物搜索结果更新中',
      );
    });
    expect(screen.getByText('人物搜索结果更新中')).toHaveClass('sr-only');
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
  });

  it('clears preserved modal background filters without changing sorting on canonical detail URLs', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97&sort=legacy');

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'legacy');
    });

    await user.click(screen.getByRole('button', { name: 'reset filters' }));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '');
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'legacy');
    });
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-result-count', '3');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.getByText('韩立')).toBeInTheDocument();
  });

  it('restores ranked sorting from the browser URL when force-static hides Next search params', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
    nextSearchParamsOverride.current = '';
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]));

    renderGallery(undefined, store);

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
    });
    const names = Array.from(screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'))
      .map((node) => node.textContent);
    expect(names).toEqual(['林若悠', '韩立', '乔梦玉']);
    expect(screen.getByRole('button', { name: '周榜' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByRole('button', { name: '随机' }));
    await waitFor(() => {
      expect(window.location.search).toBe('');
      expect(screen.getByRole('button', { name: '随机' })).toHaveAttribute('aria-pressed', 'true');
    });
    await user.click(screen.getByRole('button', { name: '周榜' }));
    await waitFor(() => {
      expect(window.location.search).toBe('?sort=ranked');
      expect(screen.getByRole('button', { name: '周榜' })).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByTestId('open-林若悠'));
    expect(pushMock).toHaveBeenCalledWith(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('plays the first-screen reveal when the gate opens and never replays it', async () => {
    window.history.replaceState({}, '', '/v51?fromHome=true');
    nextSearchParamsOverride.current = '';

    renderGallery();

    // 揭示状态类是共享契约(reveal.css 的窗口规则消费它),窗口结束后移除。
    await waitFor(() => {
      expect(screen.getByRole('main')).toHaveClass(REVEAL_STATE_CLASS);
    });
    await waitFor(() => {
      expect(screen.getByRole('main')).not.toHaveClass(REVEAL_STATE_CLASS);
    }, { timeout: 2_000 });
  });

  it('cleans the home redirect marker from the browser URL under force-static', async () => {
    window.history.replaceState({}, '', '/v51?sort=legacy&fromHome=true');
    nextSearchParamsOverride.current = '';

    renderGallery();

    await waitFor(() => {
      expect(window.location.search).toBe('?sort=legacy');
      expect(screen.getByRole('button', { name: '传统' })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('restores legacy sorting, injects the SSR previous-week top row, and preserves modal scope', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=legacy');
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'legacy');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-source', 'previous');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    expect(screen.getByRole('button', { name: '传统' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByTestId('open-林若悠'));
    expect(pushMock).toHaveBeenCalledWith(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('writes legacy sorting to the URL and clears it when returning to random', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(screen.getByRole('button', { name: '传统' }));
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'legacy');
      expect(window.location.search).toBe('?sort=legacy');
    });

    await user.click(screen.getByRole('button', { name: '随机' }));
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'discovery');
      expect(window.location.search).toBe('');
    });
  });

  it('renders ranked ordering without a featured row when the SSR Top N is unavailable', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]));

    renderGallery(undefined, store, {
      ...data,
      featuredTop: { state: 'unavailable' },
    });
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'hidden');
      expect(screen.getByTestId('character-grid')).not.toHaveAttribute('data-featured-count');
    });
    expect(screen.queryByText('上周 Top N 暂不可用，已按本周排序')).toBeNull();
  });

  it('renders discovery without a featured row when the SSR Top N is unavailable', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]));

    renderGallery(undefined, store, {
      ...data,
      featuredTop: { state: 'unavailable' },
    });
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
    });
    expect(screen.queryByText('上周 Top N 暂不可用，已按本周排序')).toBeNull();
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'hidden');
  });

  it('promotes one measured weekly row in discovery without duplicating the random tail', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    const names = Array.from(screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'))
      .map((node) => node.textContent);
    expect(names).toEqual(['乔梦玉', '林若悠', '韩立']);
    expect(new Set(names).size).toBe(3);
    expect(screen.getByRole('button', { name: '随机' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).not.toContain('sort');
  });

  it('renders the SSR previous-week top row while the weekly request is still in flight', async () => {
    const user = userEvent.setup();
    const store = createTestApplauseStore(vi.fn(
      () => new Promise<Response>(() => undefined),
    ) as typeof fetch);

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'loading');
    });
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-source', 'previous');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    const names = Array.from(screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'))
      .map((node) => node.textContent);
    expect(names).toEqual(['乔梦玉', '林若悠', '韩立']);
  });

  it('keeps the SSR previous-week top row after the weekly request fails', async () => {
    const user = userEvent.setup();
    const store = createTestApplauseStore(vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch);

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'failed');
    });
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    const names = Array.from(screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'))
      .map((node) => node.textContent);
    expect(names).toEqual(['乔梦玉', '林若悠', '韩立']);
  });

  it('renders discovery Top N without a flame toggle when the response clock leads by milliseconds', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]), APPLAUSE_TEST_NOW, 121);

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    expect(screen.getByRole('button', { name: '随机' })).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).not.toContain('sort');
  });

  it('removes featured-row semantics whenever search is active', async () => {
    window.history.replaceState({}, '', '/v51?q=%E9%98%B5%E5%A4%A9%E5%AE%97');
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store);

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'hidden');
    });
    const names = Array.from(screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'))
      .map((node) => node.textContent);
    expect(new Set(names)).toEqual(new Set(['乔梦玉', '韩立']));
  });

  it('preserves the random tail across a shallow search round trip', async () => {
    const user = userEvent.setup();
    const extraCharacters = ACTIVE_APPLAUSE_CHARACTERS
      .filter(({ characterId }) => !data.characters.some((character) => character.id === characterId))
      .slice(0, 5)
      .map((entry, index) => ({
        ...qiao,
        id: entry.characterId,
        name: entry.name,
        aliases: [],
        portrait: {
          url: `stable-${index}.webp`,
          width: 720,
          height: 1080,
          blurDataURL: 'data:image/webp;base64,UklGRg==',
        },
        cardSummary: '',
      } satisfies GalleryCharacter));
    const stableData = {
      sourceVersion: data.sourceVersion,
      generatedAt: data.generatedAt,
      characters: [...data.characters, ...extraCharacters],
    } satisfies GalleryData;
    const store = createWeeklyRankingStore(new Map(
      stableData.characters.map((character, index) => [character.id, 100 - index]),
    ));

    stubGallerySearchIndex(stableData);
    renderGallery(undefined, store, {
      ...stableData,
      featuredTop: {
        state: 'ready',
        source: 'previous',
        weekId: getBeijingPeriods(new Date(APPLAUSE_TEST_NOW)).week,
        characters: stableData.characters.slice(0, 2).map((character) => ({
          characterId: character.id,
          week: 0,
        })),
      },
    });
    await user.click(screen.getByTestId('measure-grid-2'));
    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
    });

    const readNames = () => Array.from(
      screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'),
    ).map((node) => node.textContent);
    const initialNames = readNames();
    expect(initialNames).toHaveLength(8);

    const search = screen.getByRole('textbox', { name: 'gallery search' });
    await user.type(search, '韩立');
    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'hidden');
      expect(readNames()).toEqual(['韩立']);
    });

    await user.clear(search);
    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(readNames()).toEqual(initialNames);
      expect(window.location.search).toBe('');
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('retries a failed weekly request only after ranked sorting is explicitly enabled', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    const store = createTestApplauseStore(fetchMock);

    renderGallery(undefined, store);
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'failed');
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: '周榜' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: '周榜' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'failed');
      expect(window.location.search).toBe('?sort=ranked');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'hidden');
  });

  it('clears filters without changing ranked sorting', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked&q=%E6%9E%97');

    renderGallery();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: '周榜' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    await user.click(screen.getByRole('button', { name: 'reset filters' }));
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '');
      expect(screen.getByRole('button', { name: '周榜' })).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('?sort=ranked');
    });
  });

  it('does not preserve the removed weekly sort alias', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=weekly');

    renderGallery();

    expect(screen.getByRole('button', { name: '随机' })).toHaveAttribute('aria-pressed', 'true');
    await user.click(await screen.findByTestId('open-林若悠'));
    expect(pushMock).toHaveBeenCalledWith(
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('applies the global female portrait default to gallery route targets without changing the gallery URL', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-portrait-variant', 'female');
    });

    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-href',
      '/v51/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
    );
    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-display-path',
      '/v51/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
    );
    expect(window.location.search).not.toContain('portrait');
  });

  it('applies special portraits only to characters that provide them', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('special'));

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-portrait-variant', 'special');
    });

    expect(screen.getByTestId('open-乔梦玉')).toHaveAttribute(
      'data-display-path',
      '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89?portrait=special',
    );
    expect(screen.getByTestId('open-林若悠')).toHaveAttribute(
      'data-display-path',
      '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
    );
    expect(window.location.search).not.toContain('portrait');
  });

  it('opens the exact gallery modal href without starting a redundant click-time prefetch', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E6%9E%97');

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    await user.click(screen.getByTestId('open-林若悠'));

    const href = '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0';
    expect(prefetchMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith(href, { scroll: false });
  });

  it('freezes background grid measurement as soon as a route modal starts opening', async () => {
    const user = userEvent.setup();

    renderGallery();

    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-freeze-measurements', 'false');

    await user.click(screen.getByTestId('open-林若悠'));

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-freeze-measurements', 'true');
    });
  });

  it('freezes weekly ordering during a modal transition then applies the full-ranking week update', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
    const initialCounts = new Map([
      [qiao.id, 30],
      [lin.id, 20],
      [han.id, 10],
    ]);
    const latestCounts = new Map([
      [lin.id, 40],
      [han.id, 30],
      [qiao.id, 20],
    ]);
    const weekly = {
      schemaVersion: 1,
      asOf: new Date(APPLAUSE_TEST_NOW - 1_000).toISOString(),
      timezone: 'Asia/Shanghai',
      periods: { week: getBeijingPeriods(new Date(APPLAUSE_TEST_NOW)).week },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({
        characterId,
        week: initialCounts.get(characterId) ?? 0,
      })),
    };
    const fullAsOf = new Date(APPLAUSE_TEST_NOW).toISOString();
    const full = {
      schemaVersion: 1,
      asOf: fullAsOf,
      timezone: 'Asia/Shanghai',
      periods: getBeijingPeriods(new Date(fullAsOf)),
      characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => {
        const week = latestCounts.get(characterId) ?? 0;
        return {
          characterId,
          counts: { day: week, week, month: week, year: week, total: week },
        };
      }),
    };
    const store = createTestApplauseStore(vi.fn(async (input) => new Response(
      JSON.stringify(String(input).endsWith('/rankings/weekly') ? weekly : full),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch);
    await store.ensureWeeklyRanking();
    renderGallery(undefined, store);

    const readNames = () => Array.from(
      screen.getByTestId('character-grid').querySelectorAll('[data-testid^="open-"]'),
    ).map((node) => node.textContent);
    await waitFor(() => {
      expect(readNames()).toEqual(['乔梦玉', '林若悠', '韩立']);
      expect(screen.getByTestId('modal-sequence')).toHaveAttribute('data-sequence', '乔梦玉|林若悠|韩立');
    });

    await user.click(screen.getByTestId('open-乔梦玉'));
    await act(async () => {
      await store.ensureRankings();
    });

    expect(readNames()).toEqual(['乔梦玉', '林若悠', '韩立']);
    expect(screen.getByTestId('modal-sequence')).toHaveAttribute('data-sequence', '乔梦玉|林若悠|韩立');

    await user.click(screen.getByRole('button', { name: '取消打开详情' }));
    await waitFor(() => {
      expect(readNames()).toEqual(['林若悠', '韩立', '乔梦玉']);
      expect(screen.getByTestId('modal-sequence')).toHaveAttribute('data-sequence', '林若悠|韩立|乔梦玉');
    });
  });

  it('keeps independent portrait preferences outside reset filters', async () => {
    const user = userEvent.setup();

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'false');
    });

    await user.click(screen.getByTestId('portrait-default-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    });
    await user.click(screen.getByTestId('portrait-special-toggle'));
    await waitFor(() => {
      expect(screen.getByTestId('portrait-special-toggle')).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByRole('button', { name: 'reset filters' }));

    expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByTestId('portrait-special-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(portraitStorageCodec.decodeJson(
      window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? '',
    ).data).toEqual({ female: true, special: true });
    expect(window.location.search).not.toContain('portrait');
  });

  it('keeps the topbar and sidebar expansion controls synchronized', async () => {
    const user = userEvent.setup();
    renderGallery();
    const topbar = screen.getByRole('button', { name: '收起人物筛选栏' });
    await user.click(topbar);
    expect(screen.getByRole('button', { name: '展开人物筛选栏' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: '展开筛选栏' })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: '展开筛选栏' }));
    expect(screen.getByRole('button', { name: '收起人物筛选栏' })).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens topbar navigation while retaining direct settings and ranking actions', async () => {
    const user = userEvent.setup();

    renderGallery();

    const trigger = screen.getByRole('button', { name: '切换栏目：人物列表' });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    const rankingsLink = screen.getByRole('link', { name: '排行榜' });
    expect(rankingsLink).toHaveAttribute('href', LATEST_RANKINGS_HREF);

    expect(screen.queryByRole('link', { name: '设定集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '气运库' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '更新日志' })).not.toBeInTheDocument();
    const workshopLink = screen.getByRole('link', { name: '道渊工坊' });
    expect(workshopLink).toHaveAttribute('href', '/workshop');
    expect(workshopLink).not.toHaveAttribute('data-next-link');
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const mainNavigationLinks = [
      ['设定集', '/v51/lore'],
      ['气运库', '/v51/fortunes'],
      ['更新日志', '/changelog'],
    ] as const;
    for (const [name, href] of mainNavigationLinks) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);
      expect(link).toHaveAttribute('data-next-link', 'true');
      expect(link).toHaveAttribute('data-prefetch', 'false');
    }

    expect(within(screen.getByRole('navigation', { name: '道渊 WIKI 主导航' }))
      .queryByRole('link', { name: '道渊工坊' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument();
  });

  it('opens topbar navigation while a main destination is pending', async () => {
    const user = userEvent.setup();
    pendingMainNavigationHref.current = '/v51/fortunes';

    renderGallery();
    await user.click(screen.getByRole('button', { name: '切换栏目：人物列表' }));

    const trigger = screen.getByRole('button', { name: '切换栏目：人物列表' });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });
});
