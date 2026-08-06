import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { WikiCatalogDataProvider } from '@/modules/catalog/client-data/client';
import {
  GalleryClient, GalleryClientProvider, } from '@/modules/catalog/gallery/client';
import { ModalInteractionProvider, useModalInteraction } from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui/RouteModalCoordinatorProvider';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ToastProvider } from '@/shared/ui';
import type {
  GalleryCharacter,
  GalleryData,
} from '@/modules/catalog/gallery/contracts';
import {
  encodeFavoriteListPreference,
  encodeVersionPreference,
  FAVORITES_STORAGE_KEY,
  VERSION_STORAGE_KEY,
} from '@/modules/catalog/preferences/domain';
import type { VersionKey } from '@daoyuan/catalog/versioning';
import {
  consumeShareModalPendingTarget,
  writeShareModalPendingTarget,
} from '@/modules/catalog/sharing/modal-opening';
import { resetPrefetchedRoutes } from '@/modules/catalog/modal/client';
import { flushPendingUpdates } from '@/tooling/testing/flush-pending-updates';
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';

const pushMock = vi.hoisted(() => vi.fn());
const replaceMock = vi.hoisted(() => vi.fn());
const prefetchMock = vi.hoisted(() => vi.fn());
const MODAL_NAVIGATION_OPTIONS = { scroll: false };
const GALLERY_GENERATED_AT = '2026-07-27T00:00:00.000Z';

vi.mock('@/modules/catalog/gallery/client/use-gallery-search-index', async () => {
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

vi.mock('next/navigation', async () => { const { createNextNavigationMock } = await import('@/tooling/testing/mock-next-navigation'); return createNextNavigationMock({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}); });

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
    character.id === 1 ? '只存在于全文索引的灵根设定' : '',
    character.id === 47 ? '唯一检索关键词' : '',
  ].filter(Boolean).join(' ');
}

function gallerySearchIndexResponse(
  initialData: GalleryData,
  entries = initialData.characters.map((character) => ({
    id: character.id,
    searchText: gallerySearchText(character),
  })),
): Response {
  return new Response(JSON.stringify({
    sourceVersion: initialData.sourceVersion,
    generatedAt: initialData.generatedAt,
    entries,
  }), {
    status: 200,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function stubGallerySearchIndex(initialData: GalleryData = mockData) {
  const fetchMock = vi.fn(async () => gallerySearchIndexResponse(initialData));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function getVersionCombobox(): HTMLElement {
  return screen.getByRole('combobox', { name: '版本' });
}

async function selectVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getVersionCombobox());
  await user.click(await screen.findByRole('option', { name: label }));
}

function renderGallery(options: {
  initialData?: GalleryData;
  initialVersion?: VersionKey;
  initialShareToastMessage?: string;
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
                <GalleryClientProvider dependencies={{
                  openSettings: vi.fn(),
                  consumePendingModalTarget: consumeShareModalPendingTarget,
                  resolveFortuneIndexPath: fortuneIndexPath,
                  resolveLoreIndexPath: loreIndexPath,
                }}>
                  <GalleryClient
                    initialData={options.initialData ?? mockData}
                    initialVersion={initialVersion}
                    initialShareToastMessage={options.initialShareToastMessage}
                  />
                </GalleryClientProvider>
                {options.showModalInteractionSnapshot ? <ModalInteractionSnapshot /> : null}
              </RouteModalCoordinatorProvider>
            </ModalInteractionProvider>
          </UserPreferencesProvider>
        </NuqsAdapter>
      </ToastProvider>
    </WikiCatalogDataProvider>,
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
    resetPrefetchedRoutes();
    document.head.querySelectorAll('link[data-daoyuan-modal-prefetch="image"]').forEach((node) => node.remove());
    window.history.replaceState({}, '', '/v51');
    window.localStorage.clear();
    window.sessionStorage.clear();
    stubGallerySearchIndex();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('renders server-provided initial data without fetching a public dataset', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await flushPendingUpdates();

    expect(fetch).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v\d+\.json$/));
  });

  it('does not prefetch route data during passive gallery render', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushPendingUpdates();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('uses canonical detail hrefs and opens cards through route navigation', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);

    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
    expect(screen.getByRole('dialog', { name: '正在打开 林若悠 详情' })).toHaveStyle({
      '--modal-media-aspect': '0.75',
      '--modal-image-aspect': '0.75',
      '--modal-image-height-ratio': '1.333',
    });
    expect(window.location.pathname).toBe('/v51');
  });

  it('keeps gallery search params on hidden modal navigation while links stay canonical', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E7%8E%89');
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);

    expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
  });

  it('cancels the optimistic opening modal without adding background history noise', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const thumbnail = within(linCard).getByRole('img', { name: '林若悠' });
    await act(async () => {
      fireEvent.load(thumbnail);
    });
    await user.click(within(linCard).getByRole('link', { name: '查看 林若悠 详情' }));

    expect(screen.getByRole('dialog', { name: '正在打开 林若悠 详情' })).toBeInTheDocument();
    const openingMedia = document.querySelector<HTMLElement>('.c-character-modal__media--opening');
    expect(openingMedia).not.toBeNull();
    expect(openingMedia?.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute(
      'src',
      '/fresh-lin.webp',
    );
    const modalThumbnail = openingMedia?.querySelector<HTMLImageElement>(
      '[data-image-layer="thumbnail"]',
    );
    expect(modalThumbnail).toBeInTheDocument();
    expect(modalThumbnail).not.toBe(thumbnail);
    expect(openingMedia?.querySelector('.c-character-modal__media-blur-bg')).not.toBeInTheDocument();
    expect(openingMedia?.querySelector('.c-loading-skeleton--modal-portrait')).toBeInTheDocument();

    await act(async () => {
      fireEvent.load(modalThumbnail!);
    });
    await waitFor(() => {
      expect(openingMedia?.querySelector('.c-loading-skeleton--modal-portrait')).not.toBeInTheDocument();
    });

    await user.click(screen.getByRole('button', { name: '取消打开详情' }));

    expect(screen.queryByRole('dialog', { name: '正在打开 林若悠 详情' })).not.toBeInTheDocument();
    expect(replaceMock).not.toHaveBeenCalledWith('/v51', MODAL_NAVIGATION_OPTIONS);
  });

  it('preserves modal background search after the visible URL becomes canonical', async () => {
    const user = userEvent.setup();
    window.history.replaceState({}, '', '/v51?q=%E7%8E%89&gender=%E5%A5%B3');
    renderGallery({ showModalInteractionSnapshot: true });

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    await user.click(openLink);

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe('?q=%E7%8E%89&gender=%E5%A5%B3');
    });

    window.history.replaceState({}, '', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');
    await user.click(within(linCard).getByRole('button', { name: '收藏 林若悠' }));

    await waitFor(() => {
      const state = JSON.parse(screen.getByTestId('modal-interaction-snapshot').textContent ?? '{}') as {
        backgroundSearch?: string;
      };
      expect(state.backgroundSearch).toBe('?q=%E7%8E%89&gender=%E5%A5%B3');
    });
  });

  it('opens a pending share modal target after returning to the gallery background', async () => {
    writeShareModalPendingTarget('/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89');

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    });
    expect(screen.getByRole('dialog', { name: '正在打开 乔梦玉 详情' })).toBeInTheDocument();
  });

  it('prefetches the full modal route on card intent without manual image preloads', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });
    const imageSrc = within(linCard).getByRole('img', { name: '林若悠' }).getAttribute('src') ?? '';
    expect(imageSrc).toBe('/fresh-lin.webp');

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(openLink);

    expect(prefetchMock).toHaveBeenCalledWith(
      '/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(document.head.querySelector('link[data-daoyuan-modal-prefetch="image"]')).toBeNull();

    await flushPendingUpdates();
  });

  it('leaves modified character card clicks to native browser behavior', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });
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

  it('preloads on search intent without activating an empty query', async () => {
    const user = userEvent.setup();
    const fetchMock = stubGallerySearchIndex();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
    await user.type(searchbox, '   ');

    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.queryByText('正在加载人物全文索引')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.type(searchbox, '灵根设定');
    await waitFor(() => {
      expect(screen.getByText('林若悠')).toBeInTheDocument();
      expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('waits for the complete full-text index before showing final search results', async () => {
    const user = userEvent.setup();
    let resolveFetch: ((response: Response) => void) | undefined;
    const fetchMock = vi.fn(() => new Promise<Response>((resolve) => {
      resolveFetch = resolve;
    }));
    vi.stubGlobal('fetch', fetchMock);
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await user.type(
      screen.getByRole('searchbox', { name: '搜索人物' }),
      '灵根设定',
    );

    const loadingState = await screen.findByRole('status');
    expect(loadingState).toHaveTextContent('人物全文索引加载中');
    expect(loadingState).toHaveClass('sr-only');
    expect(loadingState.closest('[aria-busy="true"]')).toBeNull();
    expect(screen.getByRole('region', { name: '人物列表' })).toBeInTheDocument();
    expect(screen.getByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(screen.getByTestId('character-card-乔梦玉')).toBeInTheDocument();
    expect(loadingState.closest('.l-results-panel')).toBeNull();
    expect(screen.queryByText('未找到匹配的人物')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('test:gallery-search');

    await act(async () => {
      resolveFetch?.(gallerySearchIndexResponse(mockData));
    });

    expect(await screen.findByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(screen.queryByTestId('character-card-乔梦玉')).not.toBeInTheDocument();
    await user.clear(screen.getByRole('searchbox', { name: '搜索人物' }));
    await waitFor(() => expect(window.location.search).toBe(''));

    await flushPendingUpdates();
  });

  it('shows a recoverable search error and retries the same projection', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 503 }))
      .mockResolvedValueOnce(gallerySearchIndexResponse(mockData));
    vi.stubGlobal('fetch', fetchMock);
    renderGallery();

    await user.type(
      screen.getByRole('searchbox', { name: '搜索人物' }),
      '灵根设定',
    );

    const errorState = await screen.findByRole('alert');
    expect(errorState).toHaveTextContent('人物全文搜索暂不可用');
    expect(errorState).toHaveTextContent('请重新加载搜索数据');
    expect(errorState).toHaveClass(
      'c-catalog-results-state',
      'c-state-view--empty',
    );
    expect(screen.queryByText('未找到匹配的人物')).not.toBeInTheDocument();

    await user.click(within(errorState).getByRole('button', { name: '重新加载' }));

    expect(await screen.findByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await user.clear(screen.getByRole('searchbox', { name: '搜索人物' }));
    expect(fetchMock).toHaveBeenCalledTimes(2);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('reuses the cached full-text index after clearing and re-entering a query', async () => {
    const user = userEvent.setup();
    const fetchMock = stubGallerySearchIndex();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
    await user.type(searchbox, '阵天宗');

    expect(await screen.findByText('乔梦玉')).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v\d+\.json$/));

    await user.clear(searchbox);
    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await user.type(searchbox, '阵天宗');

    expect(await screen.findByText('乔梦玉')).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await user.clear(searchbox);
    await waitFor(() => expect(window.location.search).toBe(''));
  });

  it('updates gallery modal context to the filtered character sequence', async () => {
    const user = userEvent.setup();
    renderGallery({ showModalInteractionSnapshot: true });

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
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
      expect(new Set(cards.map((card) => card.getAttribute('data-testid'))).size).toBe(cards.length);
    });

    const virtualGrid = screen.getByRole('region', { name: '人物列表' });
    expect(virtualGrid).toHaveClass('c-character-virtual-grid');
    await flushPendingUpdates();
  });

  it('measures virtualized columns before the first client paint', async () => {
    vi.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(this: HTMLElement) {
      if (this instanceof HTMLElement && this.classList.contains('c-character-virtual-grid')) {
        return {
          x: 0,
          y: 120,
          top: 120,
          left: 0,
          right: 720,
          bottom: 520,
          width: 720,
          height: 400,
          toJSON: () => ({}),
        } as DOMRect;
      }

      return {
        x: 0,
        y: 0,
        top: 0,
        left: 0,
        right: 0,
        bottom: 0,
        width: 0,
        height: 0,
        toJSON: () => ({}),
      } as DOMRect;
    });

    renderGallery({ initialData: makeLargeMockData(48) });
    await flushPendingUpdates();

    const virtualGrid = screen.getByRole('region', { name: '人物列表' });

    expect(virtualGrid).toHaveClass('c-character-virtual-grid');
    expect(virtualGrid).toHaveStyle({ '--virtual-grid-columns': '3' });
  });

  it('keeps searching functional when the full dataset is virtualized', async () => {
    const user = userEvent.setup();
    const largeData = makeLargeMockData(48);
    stubGallerySearchIndex(largeData);
    renderGallery({ initialData: largeData });

    await waitFor(() => {
      expect(screen.getAllByTestId(/^character-card-/).length).toBeGreaterThan(0);
    });

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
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

    const filterPanel = screen.getByRole('region', { name: '人物筛选' });
    const affiliationGroup = within(filterPanel).getByRole('group', { name: '宗门/势力' });

    await user.click(within(affiliationGroup).getByRole('button', { name: /宗门\/势力/ }));
    await user.click(within(affiliationGroup).getByRole('button', { name: '清空' }));

    expect(screen.getByText('0/2 位')).toBeInTheDocument();
    const emptyTitle = screen.getByText('未找到匹配的人物');
    expect(emptyTitle).toBeInTheDocument();
    expect(emptyTitle.closest('.c-catalog-results-state')).toHaveClass(
      'c-state-view--empty',
    );
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '清除筛选条件' }));

    expect(await screen.findByText('2/2 位')).toBeInTheDocument();
    expect(screen.getByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
  });

  it('persists favorites through the root user preferences provider', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    await user.click(within(linCard).getByRole('button', { name: '收藏 林若悠' }));

    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(
        encodeFavoriteListPreference(['林若悠']),
      );
    });

    await user.click(screen.getByRole('button', { name: '收藏' }));

    expect(screen.getByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(screen.queryByTestId('character-card-乔梦玉')).not.toBeInTheDocument();

    await flushPendingUpdates();
  });

  it('scrolls the gallery back to the top from the toolbar shortcut', async () => {
    const user = userEvent.setup();
    const scrollToSpy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回顶部' }));

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('switches page versions by updating the default version preference and replacing the version route', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushPendingUpdates();
    expect(getVersionCombobox()).toHaveTextContent('5.1');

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
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    await waitFor(() => {
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(
        encodeFavoriteListPreference([]),
      );
      expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(encodeVersionPreference('v51'));
    });
  });

  it('shows an initial share toast supplied by the server-rendered share page', async () => {
    renderGallery({ initialShareToastMessage: '分享链接已过期' });

    expect(await screen.findByRole('alert')).toHaveTextContent('分享链接已过期');
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await flushPendingUpdates();
  });
});
