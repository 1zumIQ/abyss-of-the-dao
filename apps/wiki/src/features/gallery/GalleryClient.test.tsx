import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, render, renderHook, screen, waitFor, within } from '@testing-library/react';
import { TestNotificationProvider } from '@daoyuan/notifications/testing/notification-owner';
import { installEffectTestClock } from '@daoyuan/effect-kit/testing/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { MobileShell, type MobileShellLinkComponentProps } from '@daoyuan/ui/mobile-shell';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import { FAVORITES_STORAGE_KEY, PORTRAIT_STORAGE_KEY } from '@/features/preferences/preferences';
import { portraitStorageCodec } from '@/features/preferences/preference-storage-codecs';
import { GalleryClient } from './GalleryClient';
import { useGalleryFilters } from './use-gallery-filters';
import { VersionGalleryClient } from './VersionGalleryClient';
import { WORLD_MAP_VISIBILITY_PATH } from './world-map-visibility-path';
import type { CatalogSearchState } from '@/shared/search/use-catalog-search';
import { ModalInteractionProvider, useModalInteractionSelector } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ApplauseStore } from '@daoyuan/applause/client/store';
import { ApplauseProvider } from '@daoyuan/applause/client/provider';
import { getBeijingPeriods } from '@daoyuan/applause/domain';
import { ACTIVE_APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { ToastProvider, useToast } from '@daoyuan/ui/toast';
import type { GalleryCharacter, GalleryData, GalleryOrderMode } from '@/features/gallery/gallery';
import type { AlternatePortraitVariant, PortraitPreferences } from '@/features/preferences/preferences';
import { translate, type MessageParameters } from '@daoyuan/i18n/core';
import { messages as galleryClientMessages } from './gallery-client-messages';
import { messages as galleryComponentMessages } from './components/messages';
import { uiMessages } from '@daoyuan/ui/messages';
// The gallery loads the map when it opens. Loaded here, no test waits for that against its clock.
import '@daoyuan/world-map/ui';
import { messages as worldMapMessages } from '@daoyuan/world-map/ui/messages';
import { startQueryStateNavigation } from '@/tooling/testing/query-state-navigation';

const galleryClient = (key: keyof typeof galleryClientMessages.en, parameters?: MessageParameters) =>
  translate(galleryClientMessages, 'en', key, parameters);
const galleryComponents = (key: keyof typeof galleryComponentMessages.en, parameters?: MessageParameters) =>
  translate(galleryComponentMessages, 'en', key, parameters);
const worldMap = (key: keyof typeof worldMapMessages.en, parameters?: MessageParameters) =>
  translate(worldMapMessages, 'en', key, parameters);
const ui = (key: keyof typeof uiMessages.en, parameters?: MessageParameters) =>
  translate(uiMessages, 'en', key, parameters);

const clock = installEffectTestClock();
const replaceMock = vi.hoisted(() => vi.fn());
const pushMock = vi.hoisted(() => vi.fn());
const routerSearchParams = vi.hoisted(() => vi.fn(() => new URLSearchParams(window.location.search)));
const prefetchMock = vi.hoisted(() => vi.fn());
const pendingMainNavigationHref = vi.hoisted(() => ({
  current: undefined as string | undefined,
}));
const LATEST_RANKINGS_HREF = '/applause/rankings/weekly/2026-W31' as const;
const gallerySearchStateOverride = vi.hoisted(() => {
  const ready = (ids: number[]): CatalogSearchState => ({
    status: 'ready', provider: 'substring', isUpdating: false,
    hits: ids.map((id) => ({ key: `character:${id}`, matchTier: 1, score: 0, provider: 'substring' })),
  });
  return {
    current: null as CatalogSearchState | null,
    states: new Map([['林', ready([2])], ['阵天宗', ready([251, 139])], ['韩立', ready([139])]]),
    empty: ready([]),
    idle: { status: 'idle' } as const,
  };
});

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ replace: replaceMock, push: pushMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: routerSearchParams,
}); });

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: vi.fn() }),
}));

vi.mock('next/link', async () => {
  const React = await vi.importActual<typeof import('react')>('react');
  const LinkHrefContext = React.createContext<string | undefined>(undefined);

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
    }) => React.createElement(
      LinkHrefContext.Provider,
      { value: href },
      React.createElement('a', {
        href,
            ...props,
      }, children),
    ),
    useLinkStatus: () => ({
      pending: React.useContext(LinkHrefContext) === pendingMainNavigationHref.current,
    }),
  };
});

// The client's controls and grid render as probes; the rest of the UI stays real.
vi.mock('@/features/gallery/components/FilterPanel', async (importOriginal) => ({
  ...await importOriginal<typeof import('@/features/gallery/components/FilterPanel')>(),
  FilterPanel: ({
    portraitPreferences,
    onPortraitPreferenceChange,
    hasFemalePortraits,
    hasSpecialPortraits,
    orderMode,
    onOrderModeChange,
    isCollapsed,
    onCollapsedChange,
    favoritesOnly,
    onFavoritesOnlyChange,
  }: {
    portraitPreferences: PortraitPreferences;
    onPortraitPreferenceChange: (variant: AlternatePortraitVariant, enabled: boolean) => void;
    hasFemalePortraits: boolean;
    hasSpecialPortraits: boolean;
    orderMode: GalleryOrderMode;
    onOrderModeChange: (value: GalleryOrderMode) => void;
    isCollapsed: boolean;
    onCollapsedChange: (value: boolean) => void;
    favoritesOnly: boolean;
    onFavoritesOnlyChange: (value: boolean) => void;
  }) => (
    <div role="group" aria-label="Character filters">
      <button
        type="button"
        aria-label="Female portraits"
        aria-pressed={portraitPreferences.female}
        disabled={!hasFemalePortraits}
        onClick={() => onPortraitPreferenceChange('female', !portraitPreferences.female)}
      >
        ♂
      </button>
      <button
        type="button"
        aria-label="Special portraits"
        aria-pressed={portraitPreferences.special}
        disabled={!hasSpecialPortraits}
        onClick={() => onPortraitPreferenceChange('special', !portraitPreferences.special)}
      >
        特
      </button>
      <div role="radiogroup" aria-label="Sort order">
        <button
          type="button"
          aria-label="Traditional"
          aria-pressed={orderMode === 'legacy'}
          onClick={() => onOrderModeChange('legacy')}
        >
          Traditional
        </button>
        <button
          type="button"
          aria-label="Random"
          aria-pressed={orderMode === 'discovery'}
          onClick={() => onOrderModeChange('discovery')}
        >
          Random
        </button>
        <button
          type="button"
          aria-label="Weekly rankings"
          aria-pressed={orderMode === 'ranked'}
          onClick={() => onOrderModeChange('ranked')}
        >
          Weekly rankings
        </button>
      </div>
      <button
        id="toolbar-favorites-only"
        type="button"
        aria-pressed={favoritesOnly}
        onClick={() => onFavoritesOnlyChange(!favoritesOnly)}
      >Favorites</button>
      <button
        type="button"
        aria-label={isCollapsed ? 'Expand filter panel' : 'Collapse filter panel'}
        aria-expanded={!isCollapsed}
        onClick={() => onCollapsedChange(!isCollapsed)}
      >
        {isCollapsed ? '筛选' : '收起'}
      </button>
    </div>
  ),
}));

vi.mock('@/features/gallery/components/VersionControl', () => ({
  VersionControl: () => null,
}));

vi.mock('@/features/gallery/components/VirtualizedCharacterGrid', () => ({
  VirtualizedCharacterGrid: ({
    characters,
    onColumnCountChange,
    onOpen,
    favoriteIds,
    onToggleFavorite,
  }: {
    characters: GalleryCharacter[];
    onColumnCountChange?: (columns: number) => void;
    onOpen: (character: GalleryCharacter) => void;
    favoriteIds: Set<string>;
    onToggleFavorite: (id: string) => void;
  }) => (
    <section aria-label="Character results">
        <button type="button" onClick={() => onColumnCountChange?.(2)}>
          measure two columns
        </button>
      <ul>
      {characters.map((character) => (
        <li key={character.entryId}>
          <button
            type="button"
            onClick={() => onOpen(character)}
          >
            {character.name}
          </button>
          <button
            type="button"
            aria-label={`Favorite ${character.name}`}
            aria-pressed={favoriteIds.has(character.entryId)}
            onClick={() => onToggleFavorite(character.entryId)}
          />
        </li>
      ))}
      </ul>
    </section>
  ),
}));

function characterNames() {
  return within(screen.getByRole('region', { name: 'Character results' })).getAllByRole('listitem').map((item) => item.textContent);
}
function sortButton(name: string) {
  return within(screen.getByRole('group', { name: "Character filters" })).getByRole('button', { name });
}

const lin = {
  id: 2,
  entryId: 'wiki:2',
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
  entryId: 'wiki:251',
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
  entryId: 'wiki:139',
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

// The page's search session, which a version gallery always has; the index itself is mocked below.
const BUILTIN_SEARCH_SESSION = { sourceVersion: 'v51', searchRevision: `sha256:${'a'.repeat(64)}`, token: 'a'.repeat(64) } as const;

vi.mock("./use-gallery-search-index", () => ({
  useGallerySearchIndex: ({ query, enabled }: { query: string; enabled: boolean }) => ({
    state: !enabled ? gallerySearchStateOverride.idle : gallerySearchStateOverride.current
      ?? gallerySearchStateOverride.states.get(query) ?? gallerySearchStateOverride.empty,
    preload: vi.fn(),
    retry: vi.fn(),
  }),
}));
const data = {
  source: { kind: 'builtin', version: 'v51' },
  characters: [lin, qiao, han],
} satisfies GalleryData;

function ModalSequenceProbe() {
  const state = useModalInteractionSelector((current) => current);
  return (
    <output aria-label="modal character sequence">{state.characterSequenceEntries.map((entry) => ('name' in entry ? entry.name : entry.workshopEntryId)).join('|')}</output>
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
      onNotice={(message) => showToast({ message })}
    >
      {children}
    </ApplauseProvider>
  );
}

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

async function resetGalleryFilters(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole('button', { name: galleryClient('searchCharacters') }));
  await user.click(screen.getByRole('button', { name: 'Reset' }));
  await user.click(screen.getByRole('button', { name: 'Cancel' }));
}

function renderGallery(
  backgroundSearch?: string,
  applauseStore?: ApplauseStore,
  initialData: GalleryData = data,
) {
  const gallery = (
    <MobileShell tabs={[]} title="Characters" linkComponent={TestLink}>
      <UserPreferencesProvider initialVersion="v51">
        <ModalInteractionProvider
          initialState={{
            variant: 'gallery',
            backgroundSearch,
            characterSequenceVersion: 'v51',
            characterSequenceEntries: [],
          }}
        >
          <RouteModalCoordinatorStateProvider>
            <CatalogSearchSessionProvider session={BUILTIN_SEARCH_SESSION}>
              {'packages' in initialData
                ? <GalleryClient initialData={initialData} />
                : <VersionGalleryClient initialData={initialData} rankingsHref={LATEST_RANKINGS_HREF} />}
            </CatalogSearchSessionProvider>
            <ModalSequenceProbe />
            <RouteModalOpeningView />
          </RouteModalCoordinatorStateProvider>
        </ModalInteractionProvider>
      </UserPreferencesProvider>
    </MobileShell>
  );
  return render(
    <clock.Provider>
      <TestNotificationProvider>
        <WikiCatalogDataProvider>
          <NuqsAdapter>
            <ToastProvider>
              {applauseStore ? (
                <GalleryApplauseProvider store={applauseStore}>{gallery}</GalleryApplauseProvider>
              ) : gallery}
            </ToastProvider>
          </NuqsAdapter>
        </WikiCatalogDataProvider>
      </TestNotificationProvider>
    </clock.Provider>,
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
    runner: clock.runner(),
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
    schemaVersion: 3,
    data: {
      asOf: new Date(asOf).toISOString(),
      timezone: 'Asia/Shanghai',
      periods: { week: weekId },
      characters: ACTIVE_APPLAUSE_CHARACTERS.map((character) => ({
        characterId: character.characterId,
        week: counts.get(character.characterId) ?? 0,
      })),
    },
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

/** The Wiki's answer while the world map is switched on (204) or off (200). */
function stubWorldMap(status: 200 | 204) {
  vi.stubGlobal('fetch', vi.fn(async (path: string) => new Response(null, { status: path === WORLD_MAP_VISIBILITY_PATH ? status : 404 })));
}

describe('GalleryClient', () => {
  beforeEach(async () => {
    replaceMock.mockClear();
    pushMock.mockClear();
    routerSearchParams.mockReset();
    prefetchMock.mockClear();
    pendingMainNavigationHref.current = undefined;
    gallerySearchStateOverride.current = null;
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    await startQueryStateNavigation('/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    stubWorldMap(204);
    // jsdom measures and draws nothing; the map then shows its names and marks without the painting.
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} });
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('applies current favorites when entering and leaving the favorites filter', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(await screen.findByRole('button', { name: 'Favorite 林若悠' }));
    expect(characterNames()).toHaveLength(3);
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(characterNames()).toEqual(['林若悠']));

    await user.click(screen.getByRole('button', { name: 'Favorite 林若悠' }));
    await waitFor(() => {
      expect(screen.queryByRole('region', { name: 'Character results' })).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(characterNames()).toHaveLength(3));

    await user.click(screen.getByRole('button', { name: 'Favorite 韩立' }));
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(characterNames()).toEqual(['韩立']));
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('favorites')).toBe('true'));
  });

  it('shows favorites stored by name as the same characters', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, '{"schemaVersion":1,"data":["林若悠"]}');
    const user = userEvent.setup();
    renderGallery();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Favorite 林若悠' })).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByRole('button', { name: 'Favorite 韩立' })).toHaveAttribute('aria-pressed', 'false');
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(characterNames()).toEqual(['林若悠']));
  });

  it('filters production results from the mobile sheet and restores them on reset', async () => {
    const user = userEvent.setup();
    renderGallery();
    const trigger = screen.getByRole('button', { name: 'Open filters and settings' });
    await user.click(trigger);
    const menu = await screen.findByRole('menu');
    expect(within(menu).getByRole('menuitem', { name: 'Reset' })).toBeDisabled();
    await user.click(within(menu).getByRole('menuitem', { name: 'Filters' }));
    const sheet = await screen.findByRole('dialog', { name: 'Character filters' });
    expect(within(sheet).getByRole('button', { name: 'Reset' })).toBeDisabled();
    await user.click(within(sheet).getByRole('button', { name: '男' }));
    await user.click(within(sheet).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    await waitFor(() => expect(characterNames()).toEqual(['林若悠']));

    await user.click(trigger);
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Filters' }));
    const reopenedSheet = await screen.findByRole('dialog', { name: 'Character filters' });
    const reset = within(reopenedSheet).getByRole('button', { name: 'Reset' });
    expect(reset).toBeEnabled();
    await user.click(reset);
    await waitFor(() => expect(reset).toBeDisabled());
    await user.click(within(reopenedSheet).getByRole('button', { name: 'Done' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(trigger).toHaveFocus();
    await waitFor(() => expect(window.location.search).toBe(''));
    expect(characterNames()).toHaveLength(3);
  });

  it('filters a version by map location, and never the Workshop', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '?place=qinghua');
    const version = renderGallery();
    await waitFor(() => expect(characterNames()).toEqual(['林若悠']));
    expect(screen.getByRole('button', { name: galleryComponents('openMapAt', { p0: '青华仙域' }) })).toHaveTextContent('青华仙域');
    await user.click(screen.getByRole('button', { name: worldMap('resetMap') }));
    await waitFor(() => expect(characterNames()).toHaveLength(data.characters.length));
    await waitFor(() => expect(window.location.search).not.toContain('place'));
    version.unmount();

    renderGallery(undefined, undefined, {
      source: { kind: 'workshop' },
      packages: [],
      characters: data.characters.map(({ id, ...character }) => ({
        ...character, entryId: `workshop:0198c0de-0000-7000-8000-00000000000${id}`, packageId: 'dlc:daoyuan.sky',
      })),
    });
    await waitFor(() => expect(characterNames()).toHaveLength(data.characters.length));
    expect(screen.queryByRole('region', { name: galleryComponents('worldMap') })).not.toBeInTheDocument();
  });

  it.each(['?place=qinghua', ''])('says so only when a linked place cannot be filtered (%s)', async (search) => {
    const reported = vi.fn();
    vi.stubGlobal('reportError', reported);
    vi.doMock('./components/WorldMapFilter', () => { throw new TypeError('chunk unavailable'); });
    vi.resetModules();
    try {
      window.history.replaceState(null, '', `/v51${search}`);
      renderGallery();
      await waitFor(() => expect(reported).toHaveBeenCalled());
      expect(characterNames()).toHaveLength(data.characters.length);
      const notice = screen.queryByRole('alert', { name: galleryComponents('placeFilterUnavailable') });
      if (search) expect(within(notice!).getByRole('button', { name: galleryComponents('refreshPage') })).toBeEnabled();
      else expect(notice).toBeNull();
    } finally { vi.doUnmock('./components/WorldMapFilter'); }
  });

  it('offers no map and ignores a linked place while the map is switched off', async () => {
    const user = userEvent.setup();
    stubWorldMap(200);
    window.history.replaceState(null, '', '?place=qinghua');
    renderGallery();
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(characterNames()).toHaveLength(data.characters.length);
    expect(screen.queryByRole('region', { name: galleryComponents('worldMap') })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Open filters and settings' }));
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Filters' }));
    const sheet = await screen.findByRole('dialog', { name: 'Character filters' });
    expect(within(sheet).queryByRole('button', { name: new RegExp(galleryComponents('worldMapHint'), 'u') })).not.toBeInTheDocument();
    expect(within(sheet).getByRole('button', { name: 'Reset' })).toBeDisabled();
  });

  it('names only the residents of the place it tells of, while a link to several places shows all of theirs', async () => {
    const user = userEvent.setup();
    window.history.replaceState(null, '', '?place=kunlun,shushan');
    renderGallery(undefined, undefined, { ...data, characters: [
      { ...lin, name: '白薇', affiliation: '蜀山剑门' },
      { ...qiao, name: '玄虚', affiliation: '昆仑道门' },
      han,
    ] });
    await waitFor(() => expect([...characterNames()].sort()).toEqual(['玄虚', '白薇']));
    await user.click(screen.getByRole('button', { name: /昆仑道门/u }));
    await user.click(await screen.findByRole('button', { name: worldMap('expand') }));
    const tale = await screen.findByRole('article', { name: '昆仑道门' });
    expect(within(tale).getAllByRole('link').map((link) => link.getAttribute('aria-label'))).toEqual(['玄虚']);
  });

  it('leaves only the full-screen map within reach, and the page and its bars again once it folds', async () => {
    const user = userEvent.setup();
    renderGallery();
    const trigger = screen.getByRole('button', { name: 'Open filters and settings' });
    await user.click(trigger);
    await user.click(within(await screen.findByRole('menu')).getByRole('menuitem', { name: 'Filters' }));
    await user.click(within(await screen.findByRole('dialog', { name: 'Character filters' })).getByRole('button', { name: new RegExp(galleryComponents('worldMapHint'), 'u') }));

    const fold = await screen.findByRole('button', { name: worldMap('fold') });
    const background = [
      screen.getByRole('main', { hidden: true }),
      screen.getAllByRole('banner', { hidden: true })[0]!,
      screen.getByRole('navigation', { name: ui('tabNavigation'), hidden: true }),
    ];
    for (const part of background) expect(part.closest('[inert]')).not.toBeNull();
    expect(fold.closest('[inert]')).toBeNull();

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await user.click(fold);
    for (const part of background) expect(part.closest('[inert]')).toBeNull();
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it('keeps the current search while hiding and restoring the desktop filters', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.type(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') }), '林');
    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');
    });

    const collapseButton = screen.getByRole('button', { name: galleryComponents('collapseFilterPanel') });
    expect(collapseButton).toHaveAttribute('aria-expanded', 'true');
    await user.click(collapseButton);

    const expandButton = screen.getByRole('button', { name: galleryComponents('expandFilterPanel') });
    expect(expandButton).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');

    await user.click(expandButton);
    expect(screen.getByRole('button', { name: galleryComponents('collapseFilterPanel') })).toHaveAttribute(
      'aria-expanded',
      'true',
    );
    expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');
  });

  it('reuses the filtered gallery on modal handoff but applies a new selection from a character fact', () => {
    window.history.replaceState({}, '', '/v51?gender=男');
    const input = { ...data, packages: [], favoriteIds: new Set<string>() };
    const { result, rerender } = renderHook(
      (search: string) => useGalleryFilters({ ...input, preservedBackgroundSearch: search }),
      { initialProps: '', wrapper: NuqsAdapter },
    );
    const gallery = result.current;
    rerender('?gender=男');
    expect(result.current.filterGroups).toBe(gallery.filterGroups);
    expect(result.current.candidates).toBe(gallery.candidates);

    rerender('?gender=女');
    expect(result.current.candidates.map(({ name }) => name)).toEqual([lin.name]);
  });

  it('keeps filtering from preserved modal background search on canonical detail URLs', async () => {
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97');

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');
    });
    expect(screen.getByRole('button', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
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
      expect(screen.getByText(galleryClient('updatingCharacterResults'))).toBeInTheDocument();
    });
    expect(screen.getByRole('button', { name: '乔梦玉' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '林若悠' })).not.toBeInTheDocument();
  });

  it('clears preserved modal background filters without changing sorting on canonical detail URLs', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    renderGallery('?q=%E6%9E%97&sort=legacy');

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');
      expect(sortButton('Traditional')).toHaveAttribute('aria-pressed', 'true');
    });

    await resetGalleryFilters(user);

    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('');
      expect(sortButton('Traditional')).toHaveAttribute('aria-pressed', 'true');
    });
    expect(screen.getByRole('button', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '乔梦玉' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '韩立' })).toBeInTheDocument();
  });

  it('restores ranked sorting from the URL and preserves it through modal opening', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked');
    const store = createWeeklyRankingStore(new Map([
      [lin.id, 30],
      [han.id, 20],
      [qiao.id, 10],
    ]));

    renderGallery(undefined, store);

    await waitFor(() => expect(characterNames()).toEqual(['林若悠', '韩立', '乔梦玉']));
    expect(sortButton("Weekly rankings")).toHaveAttribute('aria-pressed', 'true');

    await user.click(sortButton('Random'));
    await waitFor(() => {
      expect(window.location.search).toBe('');
      expect(sortButton('Random')).toHaveAttribute('aria-pressed', 'true');
    });
    await user.click(sortButton('Weekly rankings'));
    await waitFor(() => {
      expect(window.location.search).toBe('?sort=ranked');
      expect(sortButton("Weekly rankings")).toHaveAttribute('aria-pressed', 'true');
    });

    // A cold route transition can expose an empty query while the pathname still names the Gallery.
    pushMock.mockImplementationOnce(() => routerSearchParams.mockReturnValue(new URLSearchParams()));
    await user.click(screen.getByRole('button', { name: '林若悠' }));
    expect(sortButton('Weekly rankings')).toHaveAttribute('aria-pressed', 'true');
    expect(characterNames()).toEqual(['林若悠', '韩立', '乔梦玉']);
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('cleans the home redirect marker while preserving sorting in the URL', async () => {
    window.history.replaceState({}, '', '/v51?sort=legacy&fromHome=true');

    renderGallery();

    await waitFor(() => {
      expect(window.location.search).toBe('?sort=legacy');
      expect(sortButton('Traditional')).toHaveAttribute('aria-pressed', 'true');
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
    await user.click(screen.getByRole('button', { name: 'measure two columns' }));

    await waitFor(() => {
      expect(sortButton('Traditional')).toHaveAttribute('aria-pressed', 'true');
    });

    await user.click(screen.getByRole('button', { name: '林若悠' }));
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
  });

  it('writes legacy sorting to the URL and clears it when returning to random', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(sortButton('Traditional'));
    await waitFor(() => {
      expect(sortButton('Traditional')).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('?sort=legacy');
    });

    await user.click(sortButton('Random'));
    await waitFor(() => {
      expect(sortButton('Random')).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('');
    });
  });

  it('promotes one measured weekly row in discovery without duplicating the random tail', async () => {
    const user = userEvent.setup();
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store, featuredGalleryData([qiao.id, lin.id]));
    await user.click(screen.getByRole('button', { name: 'measure two columns' }));

    const names = characterNames();
    expect(names).toEqual(['乔梦玉', '林若悠', '韩立']);
    expect(sortButton('Random')).toHaveAttribute('aria-pressed', 'true');
    expect(window.location.search).not.toContain('sort');
  });

  it('renders search hits without mixing in weekly ranking candidates', async () => {
    window.history.replaceState({}, '', '/v51?q=%E9%98%B5%E5%A4%A9%E5%AE%97');
    const store = createWeeklyRankingStore(new Map([
      [qiao.id, 50],
      [lin.id, 30],
      [han.id, 20],
    ]));

    renderGallery(undefined, store);

    await waitFor(() => expect(new Set(characterNames())).toEqual(new Set(['乔梦玉', '韩立'])));
  });

  it('preserves the random tail across a shallow search round trip', async () => {
    const user = userEvent.setup();
    const extraCharacters = ACTIVE_APPLAUSE_CHARACTERS
      .filter(({ characterId }) => !data.characters.some((character) => character.id === characterId))
      .slice(0, 5)
      .map((entry, index) => ({
        ...qiao,
        id: entry.characterId,
        entryId: `wiki:${entry.characterId}`,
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
      source: data.source,
      characters: [...data.characters, ...extraCharacters],
    } satisfies GalleryData;
    const store = createWeeklyRankingStore(new Map(
      stableData.characters.map((character, index) => [character.id, 100 - index]),
    ));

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
    await user.click(screen.getByRole('button', { name: 'measure two columns' }));

    const readNames = characterNames;
    const initialNames = readNames();
    expect(initialNames).toHaveLength(8);

    const search = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(search, '韩立');
    await waitFor(() => {
      expect(readNames()).toEqual(['韩立']);
    });

    await user.clear(search);
    await waitFor(() => {
      expect(readNames()).toEqual(initialNames);
      expect(window.location.search).toBe('');
    });
    expect(replaceMock).not.toHaveBeenCalled();
  });

  it('retries a failed weekly request only after ranked sorting is explicitly enabled', async () => {
    const warnings = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response('{}', {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })) as typeof fetch;
    const store = createTestApplauseStore(fetchMock);

    renderGallery(undefined, store);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.click(sortButton('Weekly rankings'));
    await waitFor(() => {
      expect(sortButton("Weekly rankings")).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('?sort=ranked');
      expect(fetchMock).toHaveBeenCalledTimes(2);
    });
    await waitFor(() => { expect(warnings).toHaveBeenCalledTimes(2); });
  });

  it('clears filters without changing ranked sorting', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=ranked&q=%E6%9E%97');

    renderGallery();

    await waitFor(() => {
      expect(sortButton("Weekly rankings")).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('林');
    });
    await resetGalleryFilters(user);
    await waitFor(() => {
      expect(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') })).toHaveValue('');
      expect(sortButton("Weekly rankings")).toHaveAttribute('aria-pressed', 'true');
      expect(window.location.search).toBe('?sort=ranked');
    });
  });

  it('does not preserve the removed weekly sort alias', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=weekly');

    renderGallery();

    expect(sortButton('Random')).toHaveAttribute('aria-pressed', 'true');
    await user.click(await screen.findByRole('button', { name: '林若悠' }));
    expect(pushMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { scroll: false },
    );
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
      schemaVersion: 3,
      data: {
        asOf: new Date(APPLAUSE_TEST_NOW - 1_000).toISOString(),
        timezone: 'Asia/Shanghai',
        periods: { week: getBeijingPeriods(new Date(APPLAUSE_TEST_NOW)).week },
        characters: ACTIVE_APPLAUSE_CHARACTERS.map(({ characterId }) => ({
          characterId,
          week: initialCounts.get(characterId) ?? 0,
        })),
      },
    };
    const fullAsOf = new Date(APPLAUSE_TEST_NOW).toISOString();
    const full = {
      schemaVersion: 3,
      data: {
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
      },
    };
    const store = createTestApplauseStore(vi.fn(async (input) => new Response(
      JSON.stringify(String(input).endsWith('/rankings/weekly') ? weekly : full),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    )) as typeof fetch);
    await store.ensureWeeklyRanking();
    renderGallery(undefined, store);

    const readNames = characterNames;
    await waitFor(() => {
      expect(readNames()).toEqual(['乔梦玉', '林若悠', '韩立']);
      expect(screen.getByRole('status', { name: 'modal character sequence' })).toHaveTextContent( '乔梦玉|林若悠|韩立');
    });

    await user.click(screen.getByRole('button', { name: '乔梦玉' }));
    await act(async () => {
      await store.ensureRankings();
    });

    expect(readNames()).toEqual(['乔梦玉', '林若悠', '韩立']);
    expect(screen.getByRole('status', { name: 'modal character sequence' })).toHaveTextContent( '乔梦玉|林若悠|韩立');

    await user.click(screen.getByRole('button', { name: "Cancel" }));
    await waitFor(() => {
      expect(readNames()).toEqual(['林若悠', '韩立', '乔梦玉']);
      expect(screen.getByRole('status', { name: 'modal character sequence' })).toHaveTextContent( '林若悠|韩立|乔梦玉');
    });
  });

  it('keeps independent portrait preferences outside reset filters', async () => {
    const user = userEvent.setup();

    renderGallery();

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Female portraits' })).toHaveAttribute('aria-pressed', 'false');
    });

    await user.click(screen.getByRole('button', { name: 'Female portraits' }));

    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Female portraits' })).toHaveAttribute('aria-pressed', 'true');
    });
    await user.click(screen.getByRole('button', { name: 'Special portraits' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Special portraits' })).toHaveAttribute('aria-pressed', 'true');
    });

    await user.type(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') }), '林');
    await resetGalleryFilters(user);

    expect(screen.getByRole('button', { name: 'Female portraits' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Special portraits' })).toHaveAttribute('aria-pressed', 'true');
    expect(portraitStorageCodec.decodeJson(
      window.localStorage.getItem(PORTRAIT_STORAGE_KEY) ?? '',
    ).data).toEqual({ female: true, special: true });
    expect(window.location.search).not.toContain('portrait');
  });

  it('keeps the topbar and sidebar expansion controls synchronized', async () => {
    const user = userEvent.setup();
    renderGallery();
    const topbar = screen.getByRole('button', { name: galleryClient('collapseCharacterFilters') });
    await user.click(topbar);
    expect(screen.getByRole('button', { name: galleryClient('expandCharacterFilters') })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: galleryComponents('expandFilterPanel') })).toHaveAttribute('aria-expanded', 'false');
    await user.click(screen.getByRole('button', { name: galleryComponents('expandFilterPanel') }));
    expect(screen.getByRole('button', { name: galleryClient('collapseCharacterFilters') })).toHaveAttribute('aria-expanded', 'true');
  });

  it('opens topbar navigation while retaining direct settings and ranking actions', async () => {
    const user = userEvent.setup();

    renderGallery();

    const trigger = screen.getByRole('button', { name: ui('switchSection', { label: 'Character list' }) });
    expect(trigger).toHaveAttribute('aria-expanded', 'false');

    const rankingsLink = screen.getByRole('link', { name: "Rankings" });
    expect(rankingsLink).toHaveAttribute('href', LATEST_RANKINGS_HREF);

    expect(screen.queryByRole('link', { name: "Lore" })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: galleryClient('fortuneLibrary') })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: "Changelog" })).not.toBeInTheDocument();
    const workshopLink = screen.getByRole('link', { name: galleryClient('daoyuanWorkshop') });
    expect(workshopLink).toHaveAttribute('href', '/workshop');

    expect(screen.getByRole('button', { name: "Settings" })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: "Language" })).not.toBeInTheDocument();

    await user.click(trigger);

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
    const mainNavigationLinks = [
      ['Lore', '/v51/lore'],
      ['Fortune library', '/v51/fortunes'],
      ['Changelog', '/changelog'],
    ] as const;
    for (const [name, href] of mainNavigationLinks) {
      const link = screen.getByRole('link', { name });
      expect(link).toHaveAttribute('href', href);

    }

    expect(within(screen.getByRole('navigation', { name: galleryClient('wikiMainNavigation') }))
      .queryByRole('link', { name: galleryClient('daoyuanWorkshop') })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: "Settings" })).toBeInTheDocument();
  });

  it('opens topbar navigation while a main destination is pending', async () => {
    const user = userEvent.setup();
    pendingMainNavigationHref.current = '/v51/fortunes';

    renderGallery();
    await user.click(screen.getByRole('button', { name: ui('switchSection', { label: 'Character list' }) }));

    const trigger = screen.getByRole('button', { name: ui('switchSection', { label: 'Character list' }) });

    expect(trigger).toHaveAttribute('aria-expanded', 'true');
  });
});
