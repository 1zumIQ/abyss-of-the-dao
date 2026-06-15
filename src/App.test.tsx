import { fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsAdapter } from 'nuqs/adapters/next/app';
import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { GalleryClient } from './components/GalleryClient';
import { UserPreferencesProvider } from './components/UserPreferencesProvider';
import type { CharacterData, CharacterRecord } from './domain/character';
import { FAVORITES_STORAGE_KEY, VERSION_STORAGE_KEY } from './domain/preferences';
import type { VersionKey } from './config/versions';

const pushMock = jest.fn();
const replaceMock = jest.fn();
const MODAL_NAVIGATION_OPTIONS = { scroll: false };

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock, replace: replaceMock }),
  usePathname: () => window.location.pathname,
  useSearchParams: () => new URLSearchParams(window.location.search),
}));

const mockGetShareAction = jest.fn();
jest.mock('./app/actions/share', () => ({
  getShareAction: (...args: unknown[]) => mockGetShareAction(...args),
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

function renderGallery(options: { initialData?: CharacterData; initialVersion?: VersionKey } = {}) {
  const initialVersion = options.initialVersion ?? 'v51';

  return render(
    <NuqsAdapter>
      <UserPreferencesProvider initialVersion={initialVersion}>
        <GalleryClient
          initialData={options.initialData ?? mockData}
          initialVersion={initialVersion}
        />
      </UserPreferencesProvider>
    </NuqsAdapter>,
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
  };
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

describe('App', () => {
  beforeEach(() => {
    pushMock.mockClear();
    replaceMock.mockClear();
    mockGetShareAction.mockReset();
    mockGetShareAction.mockRejectedValue(new Error('Unexpected getShareAction call'));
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

  it('uses canonical detail hrefs and opens cards through route navigation', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);

    expect(pushMock).toHaveBeenCalledWith('/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0', MODAL_NAVIGATION_OPTIONS);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.pathname).toBe('/v51');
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

    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '阵天宗');

    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v\d+\.json$/));
  });

  it('virtualizes large gallery results while keeping first-screen cards available', async () => {
    renderGallery({ initialData: makeLargeMockData(48) });

    expect(await screen.findByTestId('character-card-测试角色01')).toBeInTheDocument();

    await waitFor(() => {
      const cards = screen.getAllByTestId(/^character-card-/);
      expect(cards.length).toBeGreaterThan(0);
      expect(cards.length).toBeLessThan(48);
    });

    const virtualGrid = screen.getByRole('region', { name: '人物列表' });
    expect(virtualGrid).toHaveClass('c-character-virtual-grid');
    expect(screen.queryByTestId('character-card-测试角色48')).not.toBeInTheDocument();
  });

  it('keeps searching functional when the full dataset is virtualized', async () => {
    const user = userEvent.setup();
    renderGallery({ initialData: makeLargeMockData(48) });

    expect(await screen.findByTestId('character-card-测试角色01')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '唯一检索关键词');

    expect(await screen.findByTestId('character-card-测试角色47')).toBeInTheDocument();
    expect(screen.getAllByTestId(/^character-card-/)).toHaveLength(1);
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
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify(['林若悠']));
    });

    await user.click(screen.getByRole('button', { name: '收藏' }));

    expect(screen.getByTestId('character-card-林若悠')).toBeInTheDocument();
    expect(screen.queryByTestId('character-card-乔梦玉')).not.toBeInTheDocument();
  });

  it('switches page versions by updating the default version preference and pushing the version route', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await flushAsyncWork();
    expect(getVersionCombobox()).toHaveTextContent('5.1');

    await selectVersion(user, '4.9');

    expect(pushMock).toHaveBeenCalledWith('/v49');
    await waitFor(() => {
      expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify('v49'));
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
      expect(window.localStorage.getItem(FAVORITES_STORAGE_KEY)).toBe(JSON.stringify([]));
      expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify('v51'));
    });
  });

  it('routes direct share landing params to the character modal route and cleans the gallery URL', async () => {
    window.history.pushState(
      {},
      '',
      '/v51?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB',
    );
    const replaceStateSpy = jest.spyOn(window.history, 'replaceState');

    renderGallery();

    const modalPath =
      '/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?rev=2&message=A%2BB&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9AC%2B%2B+A%2BB';

    await waitFor(() => expect(pushMock).toHaveBeenCalledWith(modalPath, MODAL_NAVIGATION_OPTIONS));
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.pathname).toBe('/v51');
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('routes short share landing params to the payload version modal route and cleans the gallery URL', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    const replaceStateSpy = jest.spyOn(window.history, 'replaceState');
    mockGetShareAction.mockResolvedValueOnce({
      name: '林若悠',
      version: 'v49',
      rev: 2,
      message: '这段很关键',
      fragment: '功法/能力：空明幻体',
    });

    renderGallery();

    await waitFor(() => {
      expect(pushMock).toHaveBeenCalledWith('/v49/characters/%E6%9E%97%E8%8B%A5%E6%82%A0?share=frag123xyz', MODAL_NAVIGATION_OPTIONS);
    });
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(mockGetShareAction).toHaveBeenCalledWith('frag123xyz');
    expect(window.location.pathname).toBe('/v51');
    expect(window.location.search).toBe('');
    expect(window.localStorage.getItem(VERSION_STORAGE_KEY)).toBe(JSON.stringify('v51'));
  });

  it('shows expired share landing toast without rendering a Gallery-owned dialog', async () => {
    window.history.pushState({}, '', '/v51?shareExpired=1');
    const replaceStateSpy = jest.spyOn(window.history, 'replaceState');

    renderGallery();

    expect(await screen.findByRole('status')).toHaveTextContent('分享链接已过期');
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.search).toBe('');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('keeps retryable short-share URLs intact for later retry', async () => {
    window.history.pushState({}, '', '/v51?share=frag123xyz');
    const replaceStateSpy = jest.spyOn(window.history, 'replaceState');
    mockGetShareAction.mockRejectedValueOnce(new Error('temporary share outage'));

    renderGallery();

    await waitFor(() => expect(mockGetShareAction).toHaveBeenCalledWith('frag123xyz'));
    expect(pushMock).not.toHaveBeenCalled();
    expect(replaceStateSpy).not.toHaveBeenCalledWith(null, '', '/v51');
    expect(window.location.pathname).toBe('/v51');
    expect(window.location.search).toBe('?share=frag123xyz');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
