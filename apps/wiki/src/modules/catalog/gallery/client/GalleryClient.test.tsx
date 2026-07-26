import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import {
  gallerySearchIndexCodec,
  WIKI_CATALOG_PROJECTION_REVISION_HEADER,
} from '@/modules/catalog/client-data/domain';
import {
  PORTRAIT_STORAGE_KEY,
  portraitStorageCodec,
} from '@/modules/catalog/preferences/domain';
import { GalleryClient } from './GalleryClient';
import { GalleryClientProvider } from './gallery-client-context';
import { ModalInteractionProvider, useModalInteraction } from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { resetPrefetchedRoutes } from '@/modules/catalog/modal/client';
import { ApplauseStore } from '@/modules/catalog/applause/client';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/catalog/applause/domain';
import { getBeijingPeriods } from '@daoyuan/catalog/applause/domain';
import { PUBLISHED_VERSION_KEYS } from '@daoyuan/catalog/versioning';
import { ApplauseProvider } from '@/modules/catalog/applause/client';
import { ToastProvider, useToast } from '@/shared/ui';
import type {
  GalleryCharacter,
  GalleryData,
  GalleryFeaturedRow,
  GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';
import { readGlobalCssSource } from '#test/global-css';

const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const pendingMainNavigationHref = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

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
    defaultPortraitVariant,
    onDefaultPortraitVariantChange,
    hasPortraitVariants,
    orderMode,
    rankingState,
    onOrderModeChange,
    onResetFilters,
  }: {
    query: string;
    onQueryChange: (value: string) => void;
    resultCount: number;
    totalCount: number;
    resultStatusLabel?: string;
    defaultPortraitVariant: 'male' | 'female';
    onDefaultPortraitVariantChange: (value: 'male' | 'female') => void;
    hasPortraitVariants: boolean;
    orderMode: GalleryOrderMode;
    rankingState: string;
    onOrderModeChange: (value: GalleryOrderMode) => void;
    onResetFilters: () => void;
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
        aria-pressed={defaultPortraitVariant === 'female'}
        disabled={!hasPortraitVariants}
        onClick={() => onDefaultPortraitVariantChange(defaultPortraitVariant === 'female' ? 'male' : 'female')}
      >
        ♂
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
    </div>
  ),
  VersionControl: ({ version }: { version: string }) => (
    <div data-testid="version-control" data-version={version} />
  ),
}));

vi.mock('../ui/VirtualizedCharacterGrid', () => ({
  VirtualizedCharacterGrid: ({
    characters,
    portraitVariant,
    freezeMeasurements,
    featuredRow,
    onColumnCountChange,
    getRouteTarget,
    onOpen,
    onIntentPrefetch,
  }: {
    characters: GalleryCharacter[];
    portraitVariant?: 'male' | 'female';
    freezeMeasurements?: boolean;
    featuredRow?: GalleryFeaturedRow;
    onColumnCountChange?: (columns: number) => void;
    getRouteTarget?: (character: GalleryCharacter) => { href: string; displayPath?: string };
    onOpen: (character: GalleryCharacter) => void;
    onIntentPrefetch?: (character: GalleryCharacter) => void;
  }) => (
    <ul
      data-testid="character-grid"
      data-portrait-variant={portraitVariant}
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
          <button
            type="button"
            data-testid={`prefetch-intent-${character.name}`}
            onClick={() => onIntentPrefetch?.(character)}
          >
            intent prefetch {character.name}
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
  image: 'lin.png',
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
  image: 'qiao.png',
  cardSummary: '阵天宗宗主',
} satisfies GalleryCharacter;

const han = {
  ...qiao,
  id: 139,
  name: '韩立',
  aliases: [],
  gender: '男',
  affiliation: '阵天宗',
  image: 'han-male.webp',
  imageThumb: 'han-male-thumb.webp',
  portraitVariants: {
    female: {
      image: 'han-female.webp',
      imageThumb: 'han-female-thumb.webp',
      imageSize: { width: 900, height: 1300 },
      imageThumbSize: { width: 180, height: 260 },
    },
  },
  cardSummary: '',
} satisfies GalleryCharacter;

const GALLERY_GENERATED_AT = '2026-07-27T00:00:00.000Z';
const GALLERY_SEARCH_INDEX_REVISION = `sha256:${'b'.repeat(64)}`;
const data = {
  sourceVersion: 'v51',
  generatedAt: GALLERY_GENERATED_AT,
  searchIndexRevision: GALLERY_SEARCH_INDEX_REVISION,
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
  return new Response(JSON.stringify(gallerySearchIndexCodec.encode({
    sourceVersion: initialData.sourceVersion,
    generatedAt: initialData.generatedAt,
    entries: initialData.characters.map((character) => ({
      id: character.id,
      searchText: searchTextOverrides.get(character.id)
        ?? gallerySearchText(character),
    })),
  })), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      [WIKI_CATALOG_PROJECTION_REVISION_HEADER]:
        initialData.searchIndexRevision,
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
            <GalleryClient initialData={initialData} initialVersion="v51" />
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
  }, PUBLISHED_VERSION_KEYS);
}

function createWeeklyRankingStore(
  counts: ReadonlyMap<number, number>,
  featuredTopState: 'ready' | 'unavailable' = 'ready',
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
    featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
      version,
      featuredTopState === 'ready'
        ? {
          state: 'ready',
          source: 'current',
          weekId,
          characters: [{
            characterId: ACTIVE_APPLAUSE_CHARACTERS[0].characterId,
            week: counts.get(ACTIVE_APPLAUSE_CHARACTERS[0].characterId) ?? 0,
          }],
        }
        : { state: 'unavailable' },
    ])),
  };
  return createTestApplauseStore(vi.fn(async () => new Response(JSON.stringify(body), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
      Date: new Date(now).toUTCString(),
    },
  })) as typeof fetch, now);
}

describe('GalleryClient', () => {
  beforeEach(() => {
    replaceMock.mockClear();
    pushMock.mockClear();
    prefetchMock.mockClear();
    pendingMainNavigationHref.current = undefined;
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

  it('keeps filtering from preserved modal background search on canonical detail URLs', async () => {
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97');

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-result-count', '1');
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-total-count', '3');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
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

  it('restores ranked sorting from the URL and preserves it in modal route scope', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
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

    await user.click(screen.getByTestId('open-林若悠'));
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?sort=ranked',
      { scroll: false },
    );
  });

  it('restores legacy sorting, injects the weekly top row, and preserves modal scope', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=legacy');
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store);
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-order-mode', 'legacy');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
    });
    expect(screen.getByRole('button', { name: '传统' })).toHaveAttribute('aria-pressed', 'true');

    await user.click(screen.getByTestId('open-林若悠'));
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?sort=legacy',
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

  it('shows the historical fallback toast and renders the current Top N in an active ranked gallery', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]), 'unavailable');

    renderGallery(undefined, store);
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByText('上周 Top N 暂不可用，已按本周排序')).toBeInTheDocument();
    });
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-source', 'current');
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
  });

  it('silently renders the current Top N fallback in discovery', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]), 'unavailable');

    renderGallery(undefined, store);
    await user.click(screen.getByTestId('measure-grid-2'));

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
    });
    expect(screen.queryByText('上周 Top N 暂不可用，已按本周排序')).toBeNull();
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-state', 'ready');
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-source', 'current');
    expect(screen.getByTestId('character-grid')).toHaveAttribute('data-featured-count', '2');
  });

  it('shows the historical Top N fallback toast at most once per document week across remounts', async () => {
    window.history.replaceState({}, '', '/v51?sort=ranked');
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]), 'unavailable', APPLAUSE_TEST_NOW + 7 * 24 * 60 * 60 * 1_000);
    const first = renderGallery(undefined, store);

    await screen.findByText('上周 Top N 暂不可用，已按本周排序');
    await act(async () => {
      first.unmount();
    });

    renderGallery(undefined, store);
    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-ranking-state', 'ready');
    });
    await act(async () => {
      await new Promise<void>((resolve) => window.setTimeout(resolve, 0));
    });
    expect(screen.queryByText('上周 Top N 暂不可用，已按本周排序')).toBeNull();
  });

  it('promotes one measured weekly row in discovery without duplicating the random tail', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store);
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

  it('renders discovery Top N without a flame toggle when the response clock leads by milliseconds', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]), 'ready', APPLAUSE_TEST_NOW, 121);

    renderGallery(undefined, store);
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
        image: `stable-${index}.png`,
        cardSummary: '',
      } satisfies GalleryCharacter));
    const stableData = {
      sourceVersion: data.sourceVersion,
      generatedAt: data.generatedAt,
      searchIndexRevision: data.searchIndexRevision,
      characters: [...data.characters, ...extraCharacters],
    } satisfies GalleryData;
    const store = createWeeklyRankingStore(new Map(
      stableData.characters.map((character, index) => [character.id, 100 - index]),
    ));

    stubGallerySearchIndex(stableData);
    renderGallery(undefined, store, stableData);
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
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('keeps preserved modal background filters cleared after queued URL updates settle', async () => {
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    renderGallery('?q=%E6%9E%97');

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });

    vi.useFakeTimers();
    fireEvent.click(screen.getByRole('button', { name: 'reset filters' }));
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '');

    act(() => {
      vi.advanceTimersByTime(600);
    });

    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '');
    expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-result-count', '3');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.getByText('韩立')).toBeInTheDocument();
  });

  it('applies the global female portrait default to gallery route targets without changing the gallery URL', async () => {
    window.localStorage.setItem(PORTRAIT_STORAGE_KEY, JSON.stringify('female'));

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('character-grid')).toHaveAttribute('data-portrait-variant', 'female');
    });

    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-href',
      '/modal/v51/characters/%E9%9F%A9%E7%AB%8B',
    );
    expect(screen.getByTestId('open-韩立')).toHaveAttribute(
      'data-display-path',
      '/v51/characters/%E9%9F%A9%E7%AB%8B?portrait=female',
    );
    expect(window.location.search).not.toContain('portrait');
  });

  it('preloads the gallery thumbnail on intent without manually prefetching the route', async () => {
    const user = userEvent.setup();

    renderGallery();

    await user.click(screen.getByTestId('prefetch-intent-韩立'));

    expect(prefetchMock).not.toHaveBeenCalled();
    expect(document.head.querySelector('link[data-daoyuan-modal-prefetch="image"]')).toHaveAttribute(
      'href',
      'han-male-thumb.webp',
    );
  });

  it('prefetches the exact gallery modal href before opening from a filtered background', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E6%9E%97');

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('filter-panel')).toHaveAttribute('data-query', '林');
    });
    await user.click(screen.getByTestId('open-林若悠'));

    const href = '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97';
    expect(prefetchMock).toHaveBeenCalledWith(
      href,
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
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

  it('keeps background grid measurement frozen while a gallery modal route is active', async () => {
    window.history.replaceState({}, '', '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E6%9E%97');

    renderGallery();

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
      featuredTopByVersion: Object.fromEntries(PUBLISHED_VERSION_KEYS.map((version) => [
        version,
        {
          state: 'ready',
          source: 'current',
          weekId: getBeijingPeriods(new Date(APPLAUSE_TEST_NOW)).week,
          characters: [{ characterId: lin.id, week: initialCounts.get(lin.id) ?? 0 }],
        },
      ])),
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

  it('keeps portrait default outside reset filters', async () => {
    const user = userEvent.setup();

    renderGallery();

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'false');
    });

    await user.click(screen.getByTestId('portrait-default-toggle'));

    await waitFor(() => {
      expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByRole('button', { name: 'reset filters' }));

    expect(screen.getByTestId('portrait-default-toggle')).toHaveAttribute('aria-pressed', 'true');
    expect(portraitStorageCodec.decodeJson(
      window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? '',
    ).data).toBe('female');
    expect(window.location.search).not.toContain('portrait');
  });

  it('folds page header utility links behind one action menu', async () => {
    const user = userEvent.setup();

    renderGallery();

    const trigger = screen.getByRole('button', { name: '打开页面操作菜单' });
    expect(trigger.closest('.c-action-drawer')).toHaveClass('c-action-drawer--expand-left');
    expect(trigger).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByRole('link', { name: '设定集' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '气运库' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '更新日志' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: '创意工坊' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '设置' })).not.toBeInTheDocument();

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
      expect(link).not.toHaveAttribute('data-prefetch');
      expect(link).toHaveClass(
        'c-page-header__utility-link',
        'c-wiki-main-navigation-link',
      );
    }

    const workshopLink = screen.getByRole('link', { name: '创意工坊' });
    expect(workshopLink).toHaveAttribute('href', '/workshop');
    expect(workshopLink).toHaveClass('c-page-header__utility-link');
    expect(workshopLink).not.toHaveClass('c-wiki-main-navigation-link');
    expect(workshopLink).not.toHaveAttribute('data-next-link');
    expect(workshopLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).toBeNull();
    expect(screen.getByRole('button', { name: '设置' })).toBeInTheDocument();
  });

  it('keeps the action drawer open and visibly marks a pending main destination', async () => {
    const user = userEvent.setup();
    pendingMainNavigationHref.current = '/v51/fortunes';

    renderGallery();
    await user.click(screen.getByRole('button', { name: '打开页面操作菜单' }));

    const trigger = screen.getByRole('button', { name: '关闭页面操作菜单' });
    const loreLink = screen.getByRole('link', { name: '设定集' });
    const fortuneLink = screen.getByRole('link', { name: /气运库/u });
    const changelogLink = screen.getByRole('link', { name: '更新日志' });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    expect(fortuneLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).toHaveAttribute('data-pending', 'true');
    expect(loreLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).not.toHaveAttribute('data-pending');
    expect(changelogLink.querySelector(
      '.c-wiki-main-navigation-link__pending-marker',
    )).not.toHaveAttribute('data-pending');

    const styles = readGlobalCssSource();
    expect(styles).toContain(
      '.c-page-header__utility-link.c-wiki-main-navigation-link:has(\n'
      + '  > .c-wiki-main-navigation-link__pending-marker[data-pending="true"]\n'
      + ') {',
    );
    expect(styles).toContain('border-color: var(--gold);');
    expect(styles).toContain('background: color-mix(in oklab, var(--gold) 18%');
  });

  it('keeps medium-width page header controls on the title row', () => {
    const styles = readGlobalCssSource();
    const mediumHeaderStart = styles.indexOf('@media (max-width: 57.5rem)');
    const mobileHeaderStart = styles.indexOf('@media (max-width: 45rem)', mediumHeaderStart);
    const mediumHeaderStyles = styles.slice(mediumHeaderStart, mobileHeaderStart);

    expect(mediumHeaderStyles).not.toContain('.c-page-header {\n    grid-template-columns: 1fr;');
    expect(mediumHeaderStyles).not.toContain('.c-page-header__version-control {\n    justify-self: start;');
  });

  it('layers the page header action drawer above the mobile filter panel', () => {
    const styles = readGlobalCssSource();

    expect(styles).toContain('--z-page-header-action-menu:');
    expect(styles).toContain('.c-page-header__action-menu {\n  position: relative;');
    expect(styles).toContain('z-index: var(--z-page-header-action-menu);');
    expect(styles).not.toContain('.c-page-header__action-drawer {\n  position: absolute;\n  right: 0;\n  top: calc(100% + 0.5rem);\n  z-index: var(--z-dropdown);');
  });

  it('uses one size token for the page header action trigger and drawer links', () => {
    const styles = readGlobalCssSource();

    expect(styles).toContain('--page-header-action-size:');
    expect(styles).toContain('--page-header-action-icon-size:');
    expect(styles).toContain('width: var(--page-header-action-size);');
    expect(styles).toContain('height: var(--page-header-action-size);');
    expect(styles).toContain('.c-icon-button.c-page-header__action-menu-trigger');
    expect(styles).toContain('--icon-button-size: var(--page-header-action-size);');
    expect(styles).toContain('--icon-button-icon-size: var(--page-header-action-icon-size);');
  });

  it('opens the desktop page header action drawer toward the left', () => {
    const styles = readGlobalCssSource();
    const mobileHeaderStart = styles.indexOf('@media (max-width: 45rem)');
    const desktopStyles = styles.slice(0, mobileHeaderStart);
    const mobileStyles = styles.slice(mobileHeaderStart);

    expect(desktopStyles).toContain('.c-action-drawer--expand-left .c-action-drawer__panel');
    expect(desktopStyles).toContain('transform: translate(0.5rem, -50%) scale(0.94);');
    expect(desktopStyles).toContain('.c-action-drawer--expand-left .c-action-drawer__panel[data-open="true"]');
    expect(desktopStyles).toContain('transform: translate(0, -50%) scale(1);');
    expect(desktopStyles).toContain('.c-page-header__action-menu.c-action-drawer--expand-left .c-page-header__action-drawer {\n  right: calc(100% + 0.5rem);\n  top: 50%;');
    expect(desktopStyles).toContain('flex-direction: row;');
    expect(desktopStyles).not.toContain('.c-page-header__action-drawer {\n  position: absolute;\n  right: 0;\n  top: calc(100% + 0.5rem);');

    expect(mobileStyles).toContain('.c-page-header__action-menu.c-action-drawer--expand-left .c-page-header__action-drawer {\n    right: 0;\n    top: calc(100% + 0.5rem);');
    expect(mobileStyles).toContain('flex-direction: column;');
  });

  it('delegates route, filter, and pending-share orchestration to focused gallery hooks', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/client/GalleryClient.tsx'), 'utf8');

    expect(source).toContain("from './use-gallery-filters'");
    expect(source).toContain("from '@/modules/catalog/gallery/modal-opening'");
    expect(source).toContain('title="人物小全"');
    expect(source).not.toContain('GalleryScrollTopButton');
    expect(source).toContain('useGalleryPendingModalTargetOpening');
    expect(source).not.toContain('function useQueryStateSet');
    expect(source).not.toContain('function characterNameFromPath');
    expect(source).not.toContain('function loreTitleFromPath');
    expect(source).not.toContain('function characterPathWithPortrait');
    expect(source).not.toContain('function modalOpeningImageSize');
  });

  it('keeps gallery query updates shallow and throttled', () => {
    const source = readFileSync(resolve(process.cwd(), 'src/modules/catalog/gallery/client/use-gallery-filters.ts'), 'utf8');

    expect(source).toContain('const QUERY_URL_UPDATES = throttle(300);');
    expect(source).toMatch(/useQueryState\('q', \{\s+defaultValue: '',\s+history: 'replace',\s+shallow: true,/);
    expect(source).toContain('limitUrlUpdates: QUERY_URL_UPDATES');
  });
});
