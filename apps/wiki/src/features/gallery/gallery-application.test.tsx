import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { messages as cardMessages } from '@/features/gallery/components/messages';
import { WORKSHOP_WIKI_VISIBILITY_PATH } from '@daoyuan/content/wiki-dataset/routes';
import { GalleryClient } from './GalleryClient';
import { VersionGalleryClient } from './VersionGalleryClient';
import { messages as applauseMessages } from '@daoyuan/applause/ui/messages';
import { WORLD_MAP_VISIBILITY_PATH } from './world-map-visibility-path';
import { ModalInteractionProvider, useModalInteractionSelector } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorStateProvider } from '@/features/modal/navigation/RouteModalCoordinator';
import { RouteModalOpeningView } from '@/features/modal/RouteModalOpeningView';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { BuiltinGalleryCharacter, GalleryData, WorkshopGalleryCharacter, WorkshopGalleryData } from '@/features/gallery/gallery';
import { encodeFavoriteListPreference, encodeVersionPreference } from '@/features/preferences/preference-storage-codecs';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import type { VersionKey } from '@daoyuan/content/versioning';
import { writeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';
import { translate, type LocalizedText, type MessageParameters } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';
import type { CatalogSearchSession } from '@/shared/search/search-session';
import type { Route } from 'next';
import { VERSION_LABELS, VERSION_SELECTOR_ORDER } from '@daoyuan/content/versioning';
import { MOD_PACKAGE_ID, TEMPLATE_PACKAGE_ID, workshopEntryUuid } from '@/shared/testing/workshop-datasets';
import { messages as galleryClientMessages } from './gallery-client-messages';
import { messages as galleryComponentMessages } from './components/messages';
import { messages as modalNavigationMessages } from '@/features/modal/navigation/messages';
import { messages as preferenceMessages } from '@/features/preferences/messages';
import { startQueryStateNavigation } from '@/tooling/testing/query-state-navigation';

const galleryClient = (key: keyof typeof galleryClientMessages.en, parameters?: MessageParameters) =>
  translate(galleryClientMessages, 'en', key, parameters);
const galleryComponents = (key: keyof typeof galleryComponentMessages.en, parameters?: MessageParameters) =>
  translate(galleryComponentMessages, 'en', key, parameters);
const modalNavigation = (key: keyof typeof modalNavigationMessages.en, parameters?: MessageParameters) =>
  translate(modalNavigationMessages, 'en', key, parameters);
const prefs = (key: keyof typeof preferenceMessages.en, parameters?: MessageParameters) =>
  translate(preferenceMessages, 'en', key, parameters);

const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const searchMocks = vi.hoisted(() => ({ get: vi.fn(), preload: vi.fn(), search: vi.fn(), reset: vi.fn() }));
const MODAL_NAVIGATION_OPTIONS = { scroll: false };

// Keep the gallery adapter and useCatalogSearch real; control only provider outcomes.

const shownCount = (shown: number, all: number) => galleryComponents('visibleCharacterCount', { p0: shown, p1: all });
const viewDetails = (name: string) => translate(cardMessages, 'en', 'viewCharacterDetails', { p0: name });

/** The gallery card a character's details link sits on. */
function cardOf(name: string) {
  return screen.getAllByRole('article').find((card) => within(card).queryByRole('link', { name: viewDetails(name) }));
}

vi.mock('@/shared/search/search-provider', () => ({
  getWikiCatalogSearchProvider: searchMocks.get,
  resetWikiCatalogSearchProvider: searchMocks.reset,
}));

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@daoyuan/config/testing/next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

vi.mock('@daoyuan/auth/wiki/client', () => ({
  useAuth: () => ({ openSettings: vi.fn() }),
}));

const mockData: GalleryData = {
  source: { kind: 'builtin', version: 'v51' },
  characters: [
    {
      id: 1,
      entryId: 'wiki:1',
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      affiliation: '玉灵宫',
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      portrait: {
        url: '/fresh-lin.webp',
        width: 900,
        height: 1200,
        blurDataURL: 'data:image/webp;base64,UklGRg==',
      },
      cardSummary: '玉灵宫圣女 · 天然呆 · 空明幻体',
    },
    {
      id: 2,
      entryId: 'wiki:2',
      name: '乔梦玉',
      aliases: ['阵天宗宗主'],
      affiliation: '阵天宗',
      gender: '女',
      world: '玄天界',
      realm: '合体后期',
      realmTier: '合体期',
      cardSummary: '阵天宗宗主',
    },
  ],
};

function searchResult(ids: number[]) {
  return {
    status: 'success' as const, provider: 'substring' as const,
    hits: ids.map((id) => ({ key: `character:${id}`, matchTier: 1 as const, score: 0, provider: 'substring' as const })),
  };
}

function getVersionButton(): HTMLElement {
  return screen.getByRole('button', { name: "Version" });
}

async function selectVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getVersionButton());
  await user.click(screen.getByRole('menuitem', { name: /Older versions/ }));
  await user.click(await screen.findByRole('menuitemradio', { name: label }));
}

function renderGallery(options: {
  initialData?: GalleryData;
  initialVersion?: VersionKey;
  /** The page's search session; a version gallery's own by default. */
  searchSession?: CatalogSearchSession | null;
  rankingsHref?: Route;
  initialShareToastMessage?: LocalizedText;
  showModalInteractionSnapshot?: boolean;
} = {}) {
  const initialVersion = options.initialVersion ?? 'v51';
  const initialData = options.initialData ?? mockData;
  const searchSession = options.searchSession === undefined
    ? {
      sourceVersion: initialVersion,
      searchRevision: catalogSearchRevisions[initialVersion],
      token: catalogSearchRevisions[initialVersion].slice('sha256:'.length),
    }
    : options.searchSession;

  return render(
    <WikiCatalogDataProvider>
      <ToastProvider>
        <NuqsAdapter>
          <UserPreferencesProvider initialVersion={initialVersion}>
            <ModalInteractionProvider>
              <RouteModalCoordinatorStateProvider>
                <CatalogSearchSessionProvider session={searchSession}>
                  {'packages' in initialData ? <GalleryClient initialData={initialData} /> : (
                    <VersionGalleryClient
                      initialData={initialData}
                      initialShareToastMessage={options.initialShareToastMessage}
                      rankingsHref={'rankingsHref' in options ? options.rankingsHref : '/applause/rankings/weekly/2026-W31'}
                    />
                  )}
                </CatalogSearchSessionProvider>
                {options.showModalInteractionSnapshot ? <ModalInteractionSnapshot /> : null}
                <RouteModalOpeningView />
              </RouteModalCoordinatorStateProvider>
            </ModalInteractionProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>
      </ToastProvider>
    </WikiCatalogDataProvider>,
    { wrapper: ({ children }) => <LocaleProvider initialLocale="en">{children}</LocaleProvider> },
  );
}

/**
 * Queues animation frames instead of leaving them to jsdom's frame timer, so a
 * test can run the frame that follows a render at a point it chooses.
 */
function queueAnimationFrames() {
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  vi.stubGlobal('requestAnimationFrame', (callback: FrameRequestCallback) => {
    const handle = nextFrame++;
    frames.set(handle, callback);
    return handle;
  });
  vi.stubGlobal('cancelAnimationFrame', (handle: number) => {
    frames.delete(handle);
  });

  return {
    /** Runs every pending frame, including frames those frames request, inside act. */
    runFrames() {
      act(() => {
        for (let entry = frames.entries().next(); !entry.done; entry = frames.entries().next()) {
          const [handle, callback] = entry.value;
          frames.delete(handle);
          callback(0);
        }
      });
    },
  };
}

function ModalInteractionSnapshot() {
  const state = useModalInteractionSelector((current) => current);
  return (
    <pre data-testid="modal-interaction-snapshot">
      {JSON.stringify(state)}
    </pre>
  );
}

function makeMockCharacter(index: number): BuiltinGalleryCharacter {
  const realmTier = index % 2 === 0 ? '玄仙境' : '合体期';
  const world = index % 2 === 0 ? '仙界' : '玄天界';
  const affiliation = index % 2 === 0 ? '玉灵宫' : '阵天宗';

  return {
    id: index,
    entryId: `wiki:${index}`,
    name: `测试角色${String(index).padStart(2, '0')}`,
    aliases: [`测试别名${index}`],
    affiliation,
    gender: '女',
    world,
    realm: realmTier,
    realmTier,
    portrait: {
      url: `/mock-${index}.webp`,
      width: 720,
      height: 1080,
      blurDataURL: 'data:image/webp;base64,UklGRg==',
    },
    cardSummary: `${affiliation}弟子`,
  };
}

function makeLargeMockData(count: number): GalleryData {
  return {
    source: { kind: 'builtin', version: 'v51' },
    characters: Array.from({ length: count }, (_, index) => makeMockCharacter(index + 1)),
  };
}

describe('Gallery application integration', () => {
  beforeEach(async () => {
    pushMock.mockClear();
    replaceMock.mockClear();
    prefetchMock.mockClear();
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    await startQueryStateNavigation('/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    searchMocks.preload.mockReset();
    searchMocks.reset.mockReset();
    searchMocks.get.mockReset().mockReturnValue({ preload: searchMocks.preload, search: searchMocks.search });
    searchMocks.search.mockReset().mockImplementation(async (query: string) => searchResult(
      (new Map([['玉', [1, 2]], ['阵天宗', [2]], ['灵根设定', [1]], ['唯一检索关键词', [47]]]).get(query.trim()) ?? []),
    ));
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  });

  afterEach(() => {
    act(() => { setClientLocale('en'); });
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders server-provided initial data without fetching a public dataset', async () => {
    const animationFrames = queueAnimationFrames();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: translate(applauseMessages, 'en', 'applaudCharacter', { p0: '林若悠' }) })).toBeInTheDocument();
    animationFrames.runFrames();

    expect(vi.mocked(fetch).mock.calls.map(([path]) => path)).toEqual([WORLD_MAP_VISIBILITY_PATH]);
  });

  it.each([204, 404])('offers the Workshop gallery in a version menu according to the visibility response (%s)', async (status) => {
    vi.stubGlobal('fetch', async (path: string, init?: RequestInit) => new Response(null, {
      status: path === WORKSHOP_WIKI_VISIBILITY_PATH && init?.method === 'HEAD' ? status : 405,
    }));
    renderGallery();
    await userEvent.setup().click(getVersionButton());

    const choices = within(screen.getByRole('menu')).getAllByRole('menuitem');
    expect(choices.some((item) => item.getAttribute('href') === '/vws/characters')).toBe(status === 204);
  });

  it('does not prefetch route data during passive gallery render', async () => {
    const animationFrames = queueAnimationFrames();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    animationFrames.runFrames();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('uses canonical detail hrefs and opens cards through route navigation', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    fireEvent.click(openLink);

    expect(prefetchMock).not.toHaveBeenCalled();
    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
    expect(window.location.pathname).toBe('/v51');
  });

  it('keeps gallery search params in background state while links stay canonical', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E7%8E%89');
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);

    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
  });

  it('cancels the optimistic opening modal without adding background history noise', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const thumbnail = within(linCard).getByRole('img', { name: '林若悠' }) as HTMLImageElement;
    Object.defineProperties(thumbnail, {
      complete: { configurable: true, value: true },
      naturalWidth: { configurable: true, value: 256 },
    });
    await act(async () => {
      fireEvent.load(thumbnail);
    });
    const decodedThumbnailUrl = thumbnail.currentSrc || thumbnail.src;
    await user.click(within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) }));

    const dialog = screen.getByRole('dialog', { name: modalNavigation('openingCharacterDetails', { name: '林若悠' }) });
    const modalThumbnail = within(dialog).getAllByAltText('').find((image) => (
      image.getAttribute('src') === decodedThumbnailUrl
    ));
    expect(modalThumbnail).toHaveAttribute('src', decodedThumbnailUrl);

    await user.click(screen.getByRole('button', { name: "Cancel" }));

    expect(screen.queryByRole('dialog', { name: modalNavigation('openingCharacterDetails', { name: '林若悠' }) })).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalledWith('/v51', MODAL_NAVIGATION_OPTIONS);
  });

  it('preserves modal background search after the visible URL becomes canonical', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E7%8E%89&gender=%E5%A5%B3');
    renderGallery({ showModalInteractionSnapshot: true });

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) });

    await user.click(openLink);

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe('?q=%E7%8E%89&gender=%E5%A5%B3');
    });

    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    await user.click(within(linCard).getByRole('button', { name: prefs('favoriteCharacter', { p0: '林若悠' }) }));

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe('?q=%E7%8E%89&gender=%E5%A5%B3');
    });
  });

  it('round-trips Gallery URL filters through the modal background search', async () => {
    const user = userEvent.setup();
    window.history.replaceState(
      {},
      '',
      '/v51?world=%E4%BB%99%E7%95%8C,%E7%8E%84%E5%A4%A9%E7%95%8C&searchMode=fulltext&favorites=false&sort=legacy',
    );
    renderGallery({ showModalInteractionSnapshot: true });

    expect(await screen.findByRole('status', { name: shownCount(2, 2) })).toBeInTheDocument();
    const linCard = cardOf('林若悠')!;
    await user.click(within(linCard).getByRole('link', { name: viewDetails('林若悠') }));

    const backgroundSearch = '?searchMode=fulltext&world=%E7%8E%84%E5%A4%A9%E7%95%8C&world=%E4%BB%99%E7%95%8C&sort=legacy';
    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe(backgroundSearch);
    });
    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);

    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    await user.click(within(linCard).getByRole('button', { name: prefs('favoriteCharacter', { p0: '林若悠' }) }));

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe(backgroundSearch);
    });
    expect(screen.getByRole('status', { name: shownCount(2, 2) })).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Search mode: + Content" })[0]!).toBeInTheDocument();
  });

  it('writes filter list changes to the Gallery URL and keeps sorting on reset', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=legacy&searchMode=fulltext&favorites=false');
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    const filterPanel = screen.getByRole('region', { name: "Character filters" });
    const affiliationGroup = within(filterPanel).getByRole('group', { name: "Sect / faction" });
    await user.click(within(affiliationGroup).getByRole('checkbox', { name: '玉灵宫' }));

    await waitFor(() => {
      expect(window.location.search).toBe(`?sort=legacy&searchMode=fulltext&favorites=false&affiliation=${encodeURIComponent('玉灵宫')}`);
    });

    await user.click(screen.getByRole('button', { name: galleryComponents('resetAll') }));

    await waitFor(() => {
      expect(window.location.search).toBe('?sort=legacy&searchMode=fulltext');
    });
  });

  it('lets go of realms and sects of a world the reader leaves', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', `/v51?realm=${encodeURIComponent('玄仙境')}&affiliation=${encodeURIComponent('玉灵宫,阵天宗')}`);
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await user.click(within(screen.getByRole('group', { name: galleryComponents('world') })).getByRole('checkbox', { name: '玄天界' }));

    await waitFor(() => {
      const search = new URLSearchParams(window.location.search);
      expect([search.get('world'), search.get('realm'), search.get('affiliation')]).toEqual(['玄天界', null, '阵天宗']);
    });
    expect(await screen.findByText('乔梦玉')).toBeInTheDocument();
  });

  it('opens a pending share modal target after returning to the gallery background', async () => {
    writeShareModalPendingTarget('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    });
    expect(screen.getByRole('dialog', { name: modalNavigation('openingCharacterDetails', { name: '乔梦玉' }) })).toBeInTheDocument();
  });

  it('prefetches the full modal route on card intent without manual image preloads', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) });
    const imageSrc = within(linCard).getByRole('img', { name: '林若悠' }).getAttribute('src') ?? '';
    expect(imageSrc).toBe('/fresh-lin.webp');

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(openLink);

    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full' },
    );
    expect(document.head.querySelector('link[data-daoyuan-modal-prefetch="image"]')).toBeNull();
  });

  it('leaves modified character card clicks to native browser behavior', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) });
    const preventJsdomNavigation = (event: MouseEvent) => event.preventDefault();

    document.addEventListener('click', preventJsdomNavigation);
    try {
      fireEvent.click(openLink, { metaKey: true });
    } finally {
      document.removeEventListener('click', preventJsdomNavigation);
    }

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('searches through the real hook and restores the unfiltered gallery when cleared', async () => {
    const user = userEvent.setup();
    renderGallery();
    const searchbox = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(searchbox, '   ');
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await user.type(searchbox, '灵根设定');
    await waitFor(() => expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument());
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    await user.clear(searchbox);
    expect(await screen.findByText('乔梦玉')).toBeInTheDocument();
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('keeps the gallery visible while the first provider result is pending', async () => {
    const user = userEvent.setup();
    let resolveSearch!: (result: ReturnType<typeof searchResult>) => void;
    searchMocks.search.mockImplementation(() => new Promise((resolve) => { resolveSearch = resolve; }));
    renderGallery();
    const searchbox = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(searchbox, '灵根设定');
    expect((await screen.findAllByText(galleryClient('loadingCharacterSearch'))).length).toBeGreaterThan(0);
    expect(screen.getByRole('region', { name: "Character list" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '乔梦玉' }) })).toBeInTheDocument();
    expect(screen.queryByText(galleryComponents('noMatchingCharacters'))).not.toBeInTheDocument();
    await act(async () => resolveSearch(searchResult([1])));
    await waitFor(() => expect(screen.queryByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '乔梦玉' }) })).not.toBeInTheDocument());
    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('connects explicit retry to the real hook', async () => {
    const user = userEvent.setup();
    searchMocks.search.mockImplementation(async () => ({ status: 'unavailable', reason: 'provider-failed' }));
    renderGallery();
    const searchbox = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(searchbox, '灵根设定');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent(galleryComponents('characterFullTextUnavailable'));
    searchMocks.search.mockResolvedValue(searchResult([1]));
    await user.click(within(alert).getByRole('button', { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '林若悠' }) })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: '乔梦玉' }) })).not.toBeInTheDocument();
    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('updates gallery modal context to the filtered character sequence', async () => {
    const user = userEvent.setup();
    renderGallery({ showModalInteractionSnapshot: true });

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(searchbox, '阵天宗');

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        variant?: string;
        characterSequenceVersion?: string;
        characterSequenceEntries?: { version: string; name: string }[];
      };
      expect(state.variant).toBe('gallery');
      expect(state.characterSequenceVersion).toBe('v51');
      expect(state.characterSequenceEntries).toEqual([{ version: 'v51', name: '乔梦玉' }]);
    });

    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('virtualizes large gallery results while keeping first-screen cards available', async () => {
    renderGallery({ initialData: makeLargeMockData(48) });

    await waitFor(() => {
      const cards = screen.getAllByTestId(/^character-card-/);
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.length).toBeLessThan(48);
    });

    screen.getByRole('region', { name: "Character list" });
  });

  it('keeps searching functional when the full dataset is virtualized', async () => {
    const user = userEvent.setup();
    const largeData = makeLargeMockData(48);
    renderGallery({ initialData: largeData });

    await waitFor(() => {
      expect(screen.getAllByTestId(/^character-card-/).length).toBeGreaterThan(0);
    });

    const searchbox = screen.getByRole('searchbox', { name: galleryClient('searchCharacters') });
    await user.type(searchbox, '唯一检索关键词');

    expect(await screen.findByTestId('character-card-测试角色47')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^character-card-/)).toHaveLength(1);

    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('filters characters by affiliation controls', async () => {
    const user = userEvent.setup();
    renderGallery();

    await screen.findByText('林若悠');

    const filterPanel = screen.getByRole('region', { name: "Character filters" });
    const affiliationGroup = within(filterPanel).getByRole('group', { name: "Sect / faction" });

    await user.click(within(affiliationGroup).getByRole('checkbox', { name: '玉灵宫' }));
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: shownCount(1, 2) })).toBeInTheDocument();
    await user.click(within(affiliationGroup).getByRole('checkbox', { name: '玉灵宫' }));
    await user.click(within(affiliationGroup).getByRole('checkbox', { name: '蜀山剑门' }));

    expect(screen.getByRole('status', { name: shownCount(0, 2) })).toBeInTheDocument();
    expect(screen.getByText(galleryComponents('noMatchingCharacters'))).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: galleryComponents('clearFilters') }));

    expect(await screen.findByRole('status', { name: shownCount(2, 2) })).toBeInTheDocument();
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
  });

  it('persists favorites through the root user preferences provider', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    await user.click(within(linCard).getByRole('button', { name: prefs('favoriteCharacter', { p0: '林若悠' }) }));

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(
        encodeFavoriteListPreference(['wiki:1']),
      );
    });

    await user.click(screen.getByRole('button', { name: "Favorites" }));

    expect(cardOf('林若悠')).toBeDefined();
    expect(cardOf('乔梦玉')).toBeUndefined();
  });

  it('switches page versions by updating the default version preference and replacing the version route', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    // The selector shows the stored version once the preferences provider has hydrated it.
    await waitFor(() => expect(getVersionButton()).toHaveTextContent('5.1'));

    await selectVersion(user, '4.9');

    expect(replaceMock).toHaveBeenCalledWith('/v49');
    expect(pushMock).not.toHaveBeenCalled();
    await waitFor(() => {
      expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v49'));
    });
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
  });

  it('repairs corrupt preferences while keeping the page version concrete', async () => {
    window.localStorage.setItem(FAVORITES_STORAGE_KEY, JSON.stringify({ bad: true }));
    window.localStorage.setItem(VERSION_STORAGE_KEY, JSON.stringify('latest'));

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    // The selector shows the stored version once the preferences provider has hydrated it.
    await waitFor(() => expect(getVersionButton()).toHaveTextContent('5.1'));
    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(
        encodeFavoriteListPreference([]),
      );
      expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
    });
  });

  it('localizes an active server-supplied share toast without replaying it after dismissal', async () => {
    renderGallery({ initialShareToastMessage: {
      en: 'This share link has expired',
      zh: '这个分享链接已过期',
    } });

    expect(await screen.findByRole('alert')).toHaveTextContent("This share link has expired");
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    act(() => { setClientLocale('zh'); });
    expect(screen.getByRole('alert')).toHaveTextContent('这个分享链接已过期');
    expect(screen.getAllByRole('alert')).toHaveLength(1);

    fireEvent.click(screen.getByLabelText('关闭'));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());

    act(() => { setClientLocale('en'); });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('defaults to brief search mode and toggles to full-text mode', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    const modeSwitch = screen.getAllByRole('button', { name: "Search mode: Keywords" })[0]!;

    await user.click(modeSwitch);
    expect(screen.getAllByRole('button', { name: "Search mode: + Content" })[0]!).toBeInTheDocument();
  });
});

describe('Gallery with the Workshop source', () => {
  function workshopCharacter(
    index: number,
    name: string,
    fields: Partial<WorkshopGalleryCharacter> = {},
  ): WorkshopGalleryCharacter {
    return {
      entryId: `workshop:${workshopEntryUuid(index)}`,
      packageId: TEMPLATE_PACKAGE_ID,
      name,
      aliases: [],
      affiliation: '',
      gender: '未知',
      world: '未知',
      realm: '',
      realmTier: '未知',
      cardSummary: `${name} summary`,
      ...fields,
    };
  }

  // Lin names one game faction, Su only a package's own, Mayor none.
  const lin = workshopCharacter(1, 'Lin', { gender: '女', realm: 'Golden Core', affiliation: '蜀山剑门、天剑宗' });
  const su = workshopCharacter(4, 'Su', { gender: '男', world: '玄天界', realm: '金丹后期', realmTier: '金丹期', affiliation: '天剑宗' });
  const mayor = workshopCharacter(6, 'Mayor', { packageId: MOD_PACKAGE_ID, gender: '男' });
  const workshopData: WorkshopGalleryData = {
    source: { kind: 'workshop' },
    packages: [
      { packageId: TEMPLATE_PACKAGE_ID, title: 'Template Characters' },
      { packageId: MOD_PACKAGE_ID, title: 'Sky City' },
    ],
    characters: [lin, su, mayor],
  };
  const workshopSession: CatalogSearchSession = {
    sourceVersion: 'workshop',
    searchRevision: `sha256:${'a'.repeat(64)}`,
    token: 'b'.repeat(64),
  };

  function renderWorkshopGallery(
    data: WorkshopGalleryData = workshopData,
    searchSession: CatalogSearchSession | null = null,
  ) {
    return renderGallery({ initialData: data, searchSession, rankingsHref: undefined });
  }

  function shownCharacters() {
    return screen.queryAllByRole('link', { name: /^View .+ details$/u })
      .map((link) => link.getAttribute('aria-label')!.replace(/^View (.+) details$/u, '$1'));
  }

  beforeEach(async () => {
    pushMock.mockClear();
    replaceMock.mockClear();
    await startQueryStateNavigation('/vws/characters');
    window.localStorage.clear();
    window.sessionStorage.clear();
    searchMocks.get.mockReset().mockReturnValue({ preload: searchMocks.preload, search: searchMocks.search });
    searchMocks.search.mockReset();
    vi.stubGlobal('fetch', vi.fn(async () => new Response(null, { status: 404 })));
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('shows the Workshop characters on the gallery page without version-bound controls', async () => {
    renderWorkshopGallery();

    expect(await screen.findByRole('heading', { level: 1, name: 'Workshop characters' })).toBeInTheDocument();
    expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']);
    const linCard = cardOf('Lin')!;
    expect(within(linCard).getByText('蜀山剑门、天剑宗')).toBeInTheDocument();
    expect(within(linCard).getByText('未知')).toBeInTheDocument();
    expect(within(linCard).getByText('Golden Core')).toBeInTheDocument();
    expect(within(linCard).queryByRole('button', { name: translate(applauseMessages, 'en', 'applaudCharacter', { p0: 'Lin' }) })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Rankings' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radiogroup', { name: 'Sort order' })).not.toBeInTheDocument();
  });

  it('opens a card\'s Workshop entry in the route Modal over the Workshop gallery, which steps through the filtered cards', async () => {
    window.history.replaceState({}, '', '/vws/characters?gender=%E7%94%B7');
    renderGallery({ initialData: workshopData, searchSession: null, rankingsHref: undefined, showModalInteractionSnapshot: true });

    const link = await screen.findByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: 'Su' }) });
    expect(link).toHaveAttribute('href', `/vws/characters/${workshopEntryUuid(4)}`);
    fireEvent.click(link);

    expect(pushMock).toHaveBeenCalledWith(`/modal/vws/characters/${workshopEntryUuid(4)}`, MODAL_NAVIGATION_OPTIONS);
    const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
      backgroundSearch?: string;
      characterSequenceEntries?: unknown[];
    };
    expect(state.backgroundSearch).toBe('?gender=%E7%94%B7');
    expect(shownCharacters()).toEqual(['Su', 'Mayor']);
    expect(state.characterSequenceEntries).toEqual([
      { workshopEntryId: `workshop:${workshopEntryUuid(4)}` },
      { workshopEntryId: `workshop:${workshopEntryUuid(6)}` },
    ]);
  });

  it('names the Workshop gallery as the current gallery and opens a version\'s gallery from it', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', async () => new Response(null, { status: 204 }));
    renderWorkshopGallery();

    const versionButton = await screen.findByRole('button', { name: 'Version' });
    expect(versionButton).toHaveTextContent('Workshop characters');
    await user.click(versionButton);
    expect(await screen.findByRole('menuitem', { current: 'page' })).toHaveAttribute('href', '/vws/characters');
    const latest = VERSION_SELECTOR_ORDER[0]!;
    await user.click(screen.getByRole('menuitemradio', { name: VERSION_LABELS[latest] }));

    expect(replaceMock).toHaveBeenCalledWith(`/${latest}`);
  });

  it('filters by package, preselecting the package a link names and ignoring one the gallery does not list', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', `/vws/characters?package=${encodeURIComponent(MOD_PACKAGE_ID)}`);
    const { unmount } = renderWorkshopGallery();

    await waitFor(() => expect(shownCharacters()).toEqual(['Mayor']));
    const packages = screen.getByRole('group', { name: 'Package' });
    expect(within(packages).getByRole('checkbox', { name: 'Sky City' })).toBeChecked();
    expect(within(packages).getByRole('checkbox', { name: 'Template Characters' })).not.toBeChecked();
    await user.click(within(packages).getByRole('checkbox', { name: 'Template Characters' }));
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));
    await waitFor(() => expect(new URLSearchParams(window.location.search).has('package')).toBe(false));
    unmount();

    window.history.replaceState({}, '', '/vws/characters?package=dlc%3Adaoyuan.unknown');
    renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));
  });

  it('offers no package filter for a gallery of one package', async () => {
    renderWorkshopGallery({ ...workshopData, packages: workshopData.packages.slice(0, 1), characters: [lin, su] });

    expect(await screen.findByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: 'Lin' }) })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Package' })).not.toBeInTheDocument();
  });

  const filterGroup = (key: Parameters<typeof galleryComponents>[0]) => within(screen.getByRole('group', { name: galleryComponents(key) }));

  it('lists only the filter options its characters carry, an unknown faction first', async () => {
    renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));

    const options = (key: Parameters<typeof filterGroup>[0]) => filterGroup(key).getAllByRole('checkbox').map((checkbox) => checkbox.textContent);
    expect(options('gender')).toEqual(['男', '女']);
    expect(options('world')).toEqual(['玄天界', '未知']);
    expect(options('affiliation')).toEqual(['未知', '蜀山剑门', '天剑宗']);
  });

  it('offers the realms its characters carry as seals under their world, and the unknown one outside it', async () => {
    renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));

    const realms = filterGroup('realm');
    const xuantian = within(realms.getByRole('group', { name: '玄天界' }));
    expect(xuantian.getAllByRole('button')).toEqual([realms.getByRole('button', { name: '金丹期' })]);
    expect(realms.queryByRole('group', { name: '仙界' })).not.toBeInTheDocument();
    expect(realms.getByRole('button', { name: '未知' })).toBeInTheDocument();
  });

  it.each([
    { faction: '天剑宗', shown: ['Lin', 'Su'] },
    { faction: '未知', shown: ['Mayor'] },
  ])('filters by the faction $faction and keeps it in the URL', async ({ faction, shown }) => {
    const user = userEvent.setup();
    renderWorkshopGallery();
    await user.click(filterGroup('affiliation').getByRole('checkbox', { name: faction }));
    await waitFor(() => expect(shownCharacters()).toEqual(shown));
    await waitFor(() => expect(new URLSearchParams(window.location.search).get('affiliation')).toBe(faction));
  });

  it('drops the faction from the URL once the last tick is gone', async () => {
    window.history.replaceState({}, '', `/vws/characters?affiliation=${encodeURIComponent('天剑宗')}`);
    const user = userEvent.setup();
    renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su']));
    await user.click(filterGroup('affiliation').getByRole('checkbox', { name: '天剑宗' }));
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));
    await waitFor(() => expect(new URLSearchParams(window.location.search).has('affiliation')).toBe(false));
  });

  it('keeps a realm chosen and open while the world it is named under is filtered out', async () => {
    const user = userEvent.setup();
    renderWorkshopGallery({ ...workshopData, characters: [{ ...lin, world: '魔界', realmTier: '金丹期' }, su, mayor] });
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su', 'Mayor']));

    const seal = screen.getByRole('button', { name: '金丹期' });
    seal.focus();
    await user.keyboard('{Enter}');
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin', 'Su']));
    await user.click(filterGroup('world').getByRole('checkbox', { name: '魔界' }));
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin']));
    expect(seal).toBeEnabled();
    expect(seal).toHaveAttribute('aria-pressed', 'true');
  });

  it('counts chosen realms instead of naming a run when the unknown one is among them', async () => {
    const user = userEvent.setup();
    renderWorkshopGallery({ ...workshopData, characters: [{ ...lin, realmTier: '元婴期' }, su, mayor] });
    const realms = filterGroup('realm');
    realms.getByRole('button', { name: '元婴期' }).focus();
    await user.keyboard('{Enter}');
    realms.getByRole('button', { name: '未知' }).focus();
    await user.keyboard('{Enter}');
    expect(await realms.findByText(galleryComponents('realmCount', { p0: 2 }))).toBeInTheDocument();
  });

  it('offers no filter group for a facet with fewer than two options', async () => {
    renderWorkshopGallery({ ...workshopData, characters: [mayor] });

    expect(await screen.findByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: 'Mayor' }) })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Gender' })).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: 'Sect / faction' })).not.toBeInTheDocument();
  });

  it('opens a link to a custom Workshop world and offers that world in the filter', async () => {
    window.history.replaceState({}, '', `/vws/characters?world=${encodeURIComponent('魔界')}`);
    renderWorkshopGallery({ ...workshopData, characters: [{ ...lin, world: '魔界' }, su, mayor] });

    await waitFor(() => expect(shownCharacters()).toEqual(['Lin']));
    expect(within(cardOf('Lin')!).getByText('魔界')).toBeInTheDocument();
    const worlds = screen.getByRole('group', { name: translate(cardMessages, 'en', 'world') });
    expect(within(worlds).getByRole('checkbox', { name: '魔界' })).toBeChecked();
    expect(within(worlds).getByRole('checkbox', { name: '未知' })).not.toBeChecked();
  });

  it('reads the filters a link names, keeping characters without a faction while every faction is selected', async () => {
    window.history.replaceState({}, '', `/vws/characters?affiliation=${encodeURIComponent('蜀山剑门')}`);
    const { unmount } = renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Lin']));
    unmount();

    window.history.replaceState({}, '', `/vws/characters?gender=${encodeURIComponent('男')}`);
    renderWorkshopGallery();
    await waitFor(() => expect(shownCharacters()).toEqual(['Su', 'Mayor']));
  });

  it('searches the catalog\'s Workshop search in both modes, and shows no search box without one', async () => {
    const user = userEvent.setup();
    searchMocks.search.mockResolvedValue({
      status: 'success',
      provider: 'orama',
      hits: [mayor, su].map(({ entryId }, index) => ({ key: `character:${entryId}`, matchTier: 1, score: 2 - index, provider: 'orama' })),
    });
    const { unmount } = renderWorkshopGallery(workshopData, workshopSession);

    await user.type(screen.getByRole('searchbox', { name: galleryClient('searchCharacters') }), 'healer');
    await waitFor(() => expect(shownCharacters()).toEqual(['Mayor', 'Su']));
    expect(searchMocks.get).toHaveBeenCalledWith(
      { sourceVersion: 'workshop', scope: 'characters' },
      { searchRevision: workshopSession.searchRevision, token: workshopSession.token },
      [lin, su, mayor].map(({ entryId }) => `character:${entryId}`),
    );
    expect(searchMocks.search).toHaveBeenLastCalledWith('healer', expect.any(AbortSignal), { includeContent: false });
    await user.click(screen.getAllByRole('button', { name: 'Search mode: Keywords' })[0]!);
    await waitFor(() => expect(searchMocks.search).toHaveBeenLastCalledWith('healer', expect.any(AbortSignal), { includeContent: true }));
    unmount();

    // Without the catalog's Workshop search, a query the URL still names is ignored.
    searchMocks.get.mockClear();
    renderWorkshopGallery();
    expect(await screen.findByRole('link', { name: galleryComponents('viewCharacterDetails', { p0: 'Lin' }) })).toBeInTheDocument();
    expect(screen.queryByRole('searchbox', { name: galleryClient('searchCharacters') })).not.toBeInTheDocument();
    expect(searchMocks.get).not.toHaveBeenCalled();
  });

  it('stores a favorite as its Workshop entry ID and filters to favorites', async () => {
    const user = userEvent.setup();
    renderWorkshopGallery();

    await user.click(within(await screen.findByTestId('character-card-Su')).getByRole('button', { name: prefs('favoriteCharacter', { p0: 'Su' }) }));
    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(encodeFavoriteListPreference([su.entryId]));
    });
    await user.click(screen.getByRole('button', { name: 'Favorites' }));
    await waitFor(() => expect(shownCharacters()).toEqual(['Su']));
  });

  it('shows the gallery\'s empty state for a catalog without Workshop characters', async () => {
    renderWorkshopGallery({ ...workshopData, packages: [], characters: [] });

    expect(await screen.findByText(galleryComponents('noMatchingCharacters'))).toBeInTheDocument();
  });
});
