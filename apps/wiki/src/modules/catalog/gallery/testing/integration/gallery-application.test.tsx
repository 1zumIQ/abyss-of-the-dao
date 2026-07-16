import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { stubGlobal, unstubAllGlobals } from '@daoyuan/config/testing/environment';
import {
  GalleryClient, GalleryClientProvider, } from '@/modules/catalog/gallery/client';
import { ModalInteractionProvider, useModalInteraction } from '@/modules/catalog/modal/client';
import { RouteModalCoordinatorProvider } from '@/modules/catalog/modal/ui';
import { UserPreferencesProvider } from '@/modules/catalog/preferences/client';
import { ToastProvider } from '@/shared/ui';
import type {
  CharacterData,
  CharacterRecord,
} from '@daoyuan/catalog/character/domain';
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
import { fortuneIndexPath } from '@/modules/catalog/fortune/routes';
import { loreIndexPath } from '@daoyuan/catalog/lore/routes';

const pushMock = jest.fn();
const replaceMock = jest.fn();
const prefetchMock = jest.fn();
const MODAL_NAVIGATION_OPTIONS = { scroll: false };

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock, prefetch: prefetchMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const mockData: CharacterData = {
  schemaVersion: 2,
  sourceVersion: 'v51',
  generatedAt: '2026-06-08T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 2,
    imageCount: 1,
    excludedEntries: 0,
    namelessCount: 0,
    missingGenderCount: 0,
    missingRealmCount: 0,
    missingImageCount: 0,
  },
  characters: [
    {
      id: 1,
      name: '林若悠',
      aliases: ['玉灵宫圣女'],
      enabled: true,
      sourceComment: '详细人物:林若悠',
      affiliation: '玉灵宫',
      identity: '玉灵宫圣女',
      position: '',
      gender: '女',
      world: '仙界',
      realm: '玄仙初期',
      realmTier: '玄仙境',
      appearance: '墨黑软发',
      personality: '天然呆',
      ability: '空明幻体',
      deeds: '误入上古穷奇巢穴',
      rawText: ['## 角色信息', '**姓名**：林若悠', '**身份**：玉灵宫圣女', '**性格**：天然呆', '**能力**：空明幻体', '- 功法/能力：空明幻体'].join('\n'),
      image: 'fresh-lin.png',
      imageSize: { width: 900, height: 1200 },
      imageThumb: 'fresh-lin.thumb.png',
      imageThumbSize: { width: 450, height: 600 },
    },
    {
      id: 2,
      name: '乔梦玉',
      aliases: ['阵天宗宗主'],
      enabled: true,
      sourceComment: '人物详情：乔梦玉',
      affiliation: '阵天宗',
      identity: '阵天宗宗主',
      position: '',
      gender: '女',
      world: '玄天界',
      realm: '合体后期',
      realmTier: '合体期',
      appearance: '身形颀长清瘦',
      personality: '',
      ability: '',
      deeds: '',
      rawText: '乔梦玉 阵天宗',
      image: '',
    },
  ],
};

function getVersionCombobox(): HTMLElement {
  return screen.getByRole('combobox', { name: '版本' });
}

async function selectVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getVersionCombobox());
  await user.click(await screen.findByRole('option', { name: label }));
}

function renderGallery(options: {
  initialData?: CharacterData;
  initialVersion?: VersionKey;
  initialShareToastMessage?: string;
  showModalInteractionSnapshot?: boolean;
} = {}) {
  const initialVersion = options.initialVersion ?? 'v51';

  return render(
    <ToastProvider>
      <NuqsAdapter>
        <UserPreferencesProvider initialVersion={initialVersion}>
          <ModalInteractionProvider>
            <RouteModalCoordinatorProvider>
              <GalleryClientProvider dependencies={{
                openSettings: jest.fn(),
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
    </ToastProvider>,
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

async function flushAsyncWork() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

function makeMockCharacter(index: number): CharacterRecord {
  const realmTier = index % 2 === 0 ? '玄仙境' : '合体期';
  const world = index % 2 === 0 ? '仙界' : '玄天界';
  const affiliation = index % 2 === 0 ? '玉灵宫' : '阵天宗';

  return {
    id: index,
    name: `测试角色${String(index).padStart(2, '0')}`,
    aliases: [`测试别名${index}`],
    enabled: true,
    sourceComment: `人物详情：测试角色${index}`,
    affiliation,
    identity: `${affiliation}弟子`,
    position: '',
    gender: '女',
    world,
    realm: realmTier,
    realmTier,
    appearance: '眉眼清朗',
    personality: index === 47 ? '唯一检索关键词' : '',
    ability: '',
    deeds: '',
    rawText: index === 47 ? '唯一检索关键词' : `${affiliation} ${world}`,
    image: `mock-${index}.png`,
    imageThumb: `mock-${index}.thumb.png`,
  };
}

function getPreloadedImageHref(href: string): HTMLLinkElement | null {
  return document.head.querySelector<HTMLLinkElement>(`link[rel="preload"][as="image"][href="${href}"]`);
}

function makeLargeMockData(count: number): CharacterData {
  return {
    ...mockData,
    stats: {
      ...mockData.stats,
      sourceEntries: count,
      characterCount: count,
      imageCount: count,
    },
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
    stubGlobal(
      'fetch',
      jest.fn(async (input: string | URL) => {
        throw new Error(`Unexpected fetch: ${String(input)}`);
      }),
    );
  });

  afterEach(() => {
    unstubAllGlobals();
    jest.restoreAllMocks();
  });

  it('renders server-provided initial data without fetching a public dataset', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await flushAsyncWork();

    expect(fetch).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v\d+\.json$/));
  });

  it('does not prefetch route data during passive gallery render', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushAsyncWork();

    expect(prefetchMock).not.toHaveBeenCalled();
  });

  it('uses canonical detail hrefs and opens cards through route navigation', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);

    expect(pushMock).toHaveBeenCalledWith('/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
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

    expect(pushMock).toHaveBeenCalledWith('/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?q=%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
  });

  it('cancels the optimistic opening modal without adding background history noise', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    await user.click(within(linCard).getByRole('link', { name: '查看 林若悠 详情' }));

    expect(screen.getByRole('dialog', { name: '正在打开 林若悠 详情' })).toBeInTheDocument();
    const openingMedia = document.querySelector<HTMLElement>('.c-character-modal__media--opening');
    expect(openingMedia).not.toBeNull();
    expect(openingMedia?.querySelector('.c-character-modal__media-image--opening')).toHaveAttribute('src', 'fresh-lin.thumb.png');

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
      expect(pushMock).toHaveBeenCalledWith('/v51/modal/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89', MODAL_NAVIGATION_OPTIONS);
    });
    expect(screen.getByRole('dialog', { name: '正在打开 乔梦玉 详情' })).toBeInTheDocument();
  });

  it('prefetches card modal routes and reuses visible thumbnails without duplicate image preload', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.thumb.png');

    expect(prefetchMock).not.toHaveBeenCalled();

    fireEvent.mouseEnter(openLink);

    expect(prefetchMock).toHaveBeenCalledWith(
      '/v51/modal/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0',
      { kind: 'full', onInvalidate: expect.any(Function) },
    );
    expect(getPreloadedImageHref('fresh-lin.thumb.png')).toBeNull();
    expect(getPreloadedImageHref('fresh-lin.png')).toBeNull();
  });

  it('leaves modified character card clicks to native browser behavior', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });
    const preventJsdomNavigation = (event: MouseEvent) => event.preventDefault();

    document.addEventListener('click', preventJsdomNavigation);
    try {
      fireEvent.click(openLink, { metaKey: true });
      await flushAsyncWork();
    } finally {
      document.removeEventListener('click', preventJsdomNavigation);
    }

    expect(pushMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('searches characters from the server-provided page data', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
    await user.type(searchbox, '阵天宗');

    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v\d+\.json$/));

    await user.clear(searchbox);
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
  });

  it('measures virtualized columns before the first client paint', async () => {
    jest.spyOn(window, 'requestAnimationFrame').mockImplementation(() => 1);
    jest.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    jest.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function getBoundingClientRect(this: HTMLElement) {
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
    await flushAsyncWork();

    const virtualGrid = screen.getByRole('region', { name: '人物列表' });

    expect(virtualGrid).toHaveClass('c-character-virtual-grid');
    expect(virtualGrid).toHaveStyle({ '--virtual-grid-columns': '3' });
  });

  it('keeps searching functional when the full dataset is virtualized', async () => {
    const user = userEvent.setup();
    renderGallery({ initialData: makeLargeMockData(48) });

    await waitFor(() => {
      expect(screen.getAllByTestId(/^character-card-/).length).toBeGreaterThan(0);
    });

    const searchbox = screen.getByRole('searchbox', { name: '搜索人物' });
    await user.type(searchbox, '唯一检索关键词');

    expect(await screen.findByTestId('character-card-测试角色47')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^character-card-/)).toHaveLength(1);

    await user.clear(searchbox);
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
    expect(screen.getByText('未找到匹配的人物')).toBeInTheDocument();
    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.queryByText('乔梦玉')).not.toBeInTheDocument();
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
  });

  it('scrolls the gallery back to the top from the toolbar shortcut', async () => {
    const user = userEvent.setup();
    const scrollToSpy = jest.spyOn(window, 'scrollTo').mockImplementation(() => {});

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '返回顶部' }));

    expect(scrollToSpy).toHaveBeenCalledWith({ top: 0, behavior: 'smooth' });
  });

  it('switches page versions by updating the default version preference and replacing the version route', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushAsyncWork();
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

    expect(await screen.findByRole('status')).toHaveTextContent('分享链接已过期');
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceMock).not.toHaveBeenCalled();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
