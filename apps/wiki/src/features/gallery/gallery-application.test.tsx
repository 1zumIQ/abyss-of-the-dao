import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { renderWithNotificationOwner as render } from '@daoyuan/notifications/testing/notification-owner';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { WikiCatalogDataProvider } from '@/shared/catalog/provider';
import { GalleryClient } from "./GalleryClient";
import { ModalInteractionProvider, useModalInteraction } from '@/features/modal/navigation/ModalInteractionProvider';
import { RouteModalCoordinatorProvider } from '@/features/modal/RouteModalCoordinatorProvider';
import { UserPreferencesProvider } from '@/features/preferences/UserPreferencesProvider';
import { ToastProvider } from '@daoyuan/ui/toast';
import type { GalleryCharacter, GalleryData } from '@/features/gallery/gallery';
import { encodeFavoriteListPreference, encodeVersionPreference } from '@/features/preferences/preference-storage-codecs';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from '@/features/preferences/preferences';
import type { VersionKey } from '@daoyuan/content/versioning';
import { writeShareModalPendingTarget } from '@/features/modal/share-landing/share-modal-handoff';
import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import type { LocalizedText } from '@daoyuan/i18n/core';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { LocaleProvider } from '@daoyuan/i18n/react';
import { catalogSearchRevisions } from '@daoyuan/data/search-metadata';
import { CatalogSearchSessionProvider } from '@/shared/search/CatalogSearchSessionProvider';

const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const searchMocks = vi.hoisted(() => ({ get: vi.fn(), preload: vi.fn(), search: vi.fn(), reset: vi.fn() }));
const MODAL_NAVIGATION_OPTIONS = { scroll: false };
const GALLERY_GENERATED_AT = '2026-07-27T00:00:00.000Z';

// Keep the gallery adapter and useCatalogSearch real; control only provider outcomes.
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
  sourceVersion: 'v51',
  generatedAt: GALLERY_GENERATED_AT,
  characters: [
    {
      id: 1,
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
  initialShareToastMessage?: LocalizedText;
  showModalInteractionSnapshot?: boolean;
} = {}) {
  const initialVersion = options.initialVersion ?? 'v51';

  return render(
    <WikiCatalogDataProvider>
      <ToastProvider>
        <NuqsAdapter>
          <UserPreferencesProvider initialVersion={initialVersion}>
            <ModalInteractionProvider>
              <RouteModalCoordinatorProvider>
                <CatalogSearchSessionProvider session={{
                  sourceVersion: initialVersion,
                  searchRevision: catalogSearchRevisions[initialVersion],
                  token: catalogSearchRevisions[initialVersion].slice('sha256:'.length),
                }}>
                  <GalleryClient
                    initialData={options.initialData ?? mockData}
                    initialVersion={initialVersion}
                    initialShareToastMessage={options.initialShareToastMessage}
                    rankingsHref="/applause/rankings/weekly/2026-W31"
                  />
                </CatalogSearchSessionProvider>
                {options.showModalInteractionSnapshot ? <ModalInteractionSnapshot /> : null}
              </RouteModalCoordinatorProvider>
            </ModalInteractionProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>
      </ToastProvider>
    </WikiCatalogDataProvider>,
    { wrapper: ({ children }) => <LocaleProvider initialLocale="en">{children}</LocaleProvider> },
  );
}

function ModalInteractionSnapshot() {
  const { state } = useModalInteraction();
  return (
    <pre data-testid="modal-interaction-snapshot">
      {JSON.stringify(state)}
    </pre>
  );
}

function makeMockCharacter(index: number): GalleryCharacter {
  const realmTier = index % 2 === 0 ? '玄仙境' : '合体期';
  const world = index % 2 === 0 ? '仙界' : '玄天界';
  const affiliation = index % 2 === 0 ? '玉灵宫' : '阵天宗';

  return {
    id: index,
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
    sourceVersion: 'v51',
    generatedAt: GALLERY_GENERATED_AT,
    characters: Array.from({ length: count }, (_, index) => makeMockCharacter(index + 1)),
  };
}

describe('Gallery application integration', () => {
  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    prefetchMock.mockClear();
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    searchMocks.preload.mockReset();
    searchMocks.reset.mockReset();
    searchMocks.get.mockReset().mockReturnValue({ preload: searchMocks.preload, search: searchMocks.search });
    searchMocks.search.mockReset().mockImplementation(async (query: string) => searchResult(
      (new Map([['玉', [1, 2]], ['阵天宗', [2]], ['灵根设定', [1]], ['唯一检索关键词', [47]]]).get(query.trim()) ?? []),
    ));
    vi.stubGlobal('fetch', vi.fn());
  });

  afterEach(async () => {
    act(() => { setClientLocale('en'); });
    await flushPendingUpdates();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders server-provided initial data without fetching a public dataset', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await flushPendingUpdates();

    expect(fetch).not.toHaveBeenCalled();
  });

  it('does not prefetch route data during passive gallery render', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushPendingUpdates();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('uses canonical detail hrefs and opens cards through route navigation', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: "View 林若悠 details" });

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
    const openLink = within(linCard).getByRole('link', { name: "View 林若悠 details" });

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
    await user.click(within(linCard).getByRole('link', { name: "View 林若悠 details" }));

    const dialog = screen.getByRole('dialog', { name: "Opening 林若悠 details" });
    expect(dialog).toBeInTheDocument();
    const modalThumbnail = within(dialog).getAllByAltText('').find((image) => (
      image.getAttribute('src') === decodedThumbnailUrl
    ));
    expect(modalThumbnail).toHaveAttribute('src', decodedThumbnailUrl);

    await user.click(screen.getByRole('button', { name: "Cancel opening details" }));

    expect(screen.queryByRole('dialog', { name: "Opening 林若悠 details" })).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalledWith('/v51', MODAL_NAVIGATION_OPTIONS);
  });

  it('preserves modal background search after the visible URL becomes canonical', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E7%8E%89&gender=%E5%A5%B3');
    renderGallery({ showModalInteractionSnapshot: true });

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: "View 林若悠 details" });

    await user.click(openLink);

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe('?q=%E7%8E%89&gender=%E5%A5%B3');
    });

    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    await user.click(within(linCard).getByRole('button', { name: "Add 林若悠 to favorites" }));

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

    expect(await screen.findByText('2/2 characters')).toBeInTheDocument();
    const linCard = screen.getByTestId('character-card-林若悠');
    await user.click(within(linCard).getByRole('link', { name: "View 林若悠 details" }));

    const backgroundSearch = '?searchMode=fulltext&world=%E7%8E%84%E5%A4%A9%E7%95%8C&world=%E4%BB%99%E7%95%8C&sort=legacy';
    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe(backgroundSearch);
    });
    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);

    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    await user.click(within(linCard).getByRole('button', { name: "Add 林若悠 to favorites" }));

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe(backgroundSearch);
    });
    expect(screen.getByText('2/2 characters')).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: "Search mode: + Content" })[0]!).toBeInTheDocument();
  });

  it('writes filter list changes to the Gallery URL and keeps sorting on reset', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?sort=legacy&searchMode=fulltext&favorites=false');
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    const filterPanel = screen.getByRole('region', { name: "Character filters" });
    const affiliationGroup = within(filterPanel).getByRole('group', { name: "Sect / faction" });
    await user.click(within(affiliationGroup).getByRole('button', { name: /Sect \/ faction/ }));
    await user.click(within(affiliationGroup).getByRole('button', { name: "Clear" }));

    await waitFor(() => {
      expect(window.location.search).toBe('?sort=legacy&searchMode=fulltext&favorites=false&affiliation=');
    });

    await user.click(screen.getByRole('button', { name: "Clear filters" }));

    await waitFor(() => {
      expect(window.location.search).toBe('?sort=legacy&searchMode=fulltext');
    });
  });

  it('opens a pending share modal target after returning to the gallery background', async () => {
    writeShareModalPendingTarget('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    });
    expect(screen.getByRole('dialog', { name: "Opening 乔梦玉 details" })).toBeInTheDocument();
  });

  it('prefetches the full modal route on card intent without manual image preloads', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: "View 林若悠 details" });
    const imageSrc = within(linCard).getByRole('img', { name: '林若悠' }).getAttribute('src') ?? '';
    expect(imageSrc).toBe('/fresh-lin.webp');

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(openLink);

    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full' },
    );
    expect(document.head.querySelector('link[data-daoyuan-modal-prefetch="image"]')).toBeNull();

    await flushPendingUpdates();
  });

  it('leaves modified character card clicks to native browser behavior', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: "View 林若悠 details" });
    const preventJsdomNavigation = (event: MouseEvent) => event.preventDefault();

    document.addEventListener('click', preventJsdomNavigation);
    try {
      fireEvent.click(openLink, { metaKey: true });
      await flushPendingUpdates();
    } finally {
      document.removeEventListener('click', preventJsdomNavigation);
    }

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('searches through the real hook and restores the unfiltered gallery when cleared', async () => {
    const user = userEvent.setup();
    renderGallery();
    const searchbox = screen.getByRole('searchbox', { name: "Search characters" });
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
    const searchbox = screen.getByRole('searchbox', { name: "Search characters" });
    await user.type(searchbox, '灵根设定');
    expect(await screen.findByRole('status')).toHaveTextContent("Loading character search data");
    expect(screen.getByRole('region', { name: "Character list" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "View 林若悠 details" })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: "View 乔梦玉 details" })).toBeInTheDocument();
    expect(screen.queryByText("No matching characters")).not.toBeInTheDocument();
    await act(async () => resolveSearch(searchResult([1])));
    await waitFor(() => expect(screen.queryByRole('link', { name: "View 乔梦玉 details" })).not.toBeInTheDocument());
    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('connects explicit retry to the real hook', async () => {
    const user = userEvent.setup();
    searchMocks.search.mockImplementation(async () => ({ status: 'unavailable', reason: 'provider-failed' }));
    renderGallery();
    const searchbox = screen.getByRole('searchbox', { name: "Search characters" });
    await user.type(searchbox, '灵根设定');
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent("Character full-text search is currently unavailable");
    searchMocks.search.mockResolvedValue(searchResult([1]));
    await user.click(within(alert).getByRole('button', { name: "Reload" }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(screen.getByRole('link', { name: "View 林若悠 details" })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: "View 乔梦玉 details" })).not.toBeInTheDocument();
    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('updates gallery modal context to the filtered character sequence', async () => {
    const user = userEvent.setup();
    renderGallery({ showModalInteractionSnapshot: true });

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox', { name: "Search characters" });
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

    await flushPendingUpdates();
  });

  it('virtualizes large gallery results while keeping first-screen cards available', async () => {
    renderGallery({ initialData: makeLargeMockData(48) });

    await waitFor(() => {
      const cards = screen.getAllByTestId(/^character-card-/);
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.length).toBeLessThan(48);
    });

    screen.getByRole('region', { name: "Character list" });
    await flushPendingUpdates();
  });

  it('keeps searching functional when the full dataset is virtualized', async () => {
    const user = userEvent.setup();
    const largeData = makeLargeMockData(48);
    renderGallery({ initialData: largeData });

    await waitFor(() => {
      expect(screen.getAllByTestId(/^character-card-/).length).toBeGreaterThan(0);
    });

    const searchbox = screen.getByRole('searchbox', { name: "Search characters" });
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

    await user.click(within(affiliationGroup).getByRole('button', { name: /Sect \/ faction/ }));
    await user.click(within(affiliationGroup).getByRole('button', { name: "Clear" }));

    expect(screen.getByText("0/2 characters")).toBeInTheDocument();
    expect(screen.getByText("No matching characters")).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Clear filters" }));

    expect(await screen.findByText("2/2 characters")).toBeInTheDocument();
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
  });

  it('persists favorites through the root user preferences provider', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    await user.click(within(linCard).getByRole('button', { name: "Add 林若悠 to favorites" }));

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(
        encodeFavoriteListPreference(['wiki:1']),
      );
    });

    await user.click(screen.getByRole('button', { name: "Favorites" }));

    expect(screen.getByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(screen.queryByTestId('character-card-乔梦玉')).not.toBeInTheDocument();

    await flushPendingUpdates();
  });

  it('scrolls the gallery back to the top from the toolbar shortcut', async () => {
    const user = userEvent.setup();
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: "Back to top" }));

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('switches page versions by updating the default version preference and replacing the version route', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushPendingUpdates();
    expect(getVersionButton()).toHaveTextContent('5.1');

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
    expect(getVersionButton()).toHaveTextContent('5.1');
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

    await flushPendingUpdates();
  });

  it('defaults to brief search mode and toggles to full-text mode', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    const modeSwitch = screen.getAllByRole('button', { name: "Search mode: Keywords" })[0]!;
    expect(modeSwitch).toBeInTheDocument();

    await user.click(modeSwitch);
    expect(screen.getAllByRole('button', { name: "Search mode: + Content" })[0]!).toBeInTheDocument();
  });
});
