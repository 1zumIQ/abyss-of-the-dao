import { fireEvent, render, screen, waitFor, within, act } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import React, { StrictMode } from 'react';
import { stubGlobal, unstubAllGlobals } from '#test/helpers';
import { App } from './App';
import { GalleryClient } from './components/GalleryClient';
import type { CharacterData } from './domain/character';
import { DEFAULT_SHARE_MESSAGE } from './domain/share';

const pushMock = jest.fn();

jest.mock('next/navigation', () => ({
  useRouter: () => ({ push: pushMock }),
}));

const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const VERSION_KEY = 'daoyuan_character_gallery_version';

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

const mockV49Data: CharacterData = {
  ...mockData,
  sourceVersion: 'v49',
  characters: [
    {
      ...mockData.characters[0],
      identity: '',
      appearance: '',
      personality: '',
      ability: '',
      deeds: '',
      rawText: ['现状：4.9 林若悠设定', '## 角色信息', '**身份**：玉灵宫圣女', '- 功法/能力：空明幻体'].join('\n'),
      image: 'old-lin.png',
    },
  ],
};

const mockV50Data = {
  ...mockData,
  sourceVersion: 'v50',
  characters: [
    {
      ...mockData.characters[0],
      rawText: ['现状：5.0 林若悠设定', '## 角色信息', '**身份**：玉灵宫圣女'].join('\n'),
      image: 'mid-lin.png',
    },
  ],
};

function deferredJsonResponse(data: unknown) {
  let resolveResponse!: (response: Response) => void;
  const responsePromise = new Promise<Response>((resolve) => {
    resolveResponse = resolve;
  });

  return {
    responsePromise,
    resolveResponse: () => resolveResponse({ ok: true, json: async () => data } as Response),
  };
}

function getVersionCombobox(): HTMLElement {
  return screen.getByRole('combobox', { name: '版本' });
}

function getModalVersionTag(dialog: HTMLElement): HTMLElement {
  const tag = dialog.querySelector('.c-character-modal__version-tag');
  if (!(tag instanceof HTMLElement)) throw new Error('Modal version tag not found');
  return tag;
}

async function selectVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getVersionCombobox());
  await user.click(await screen.findByRole('option', { name: label }));
}

function renderGallery(options: { initialData?: typeof mockData; initialVersion?: 'v49' | 'v50' | 'v51' } = {}) {
  return render(
    <GalleryClient
      initialData={options.initialData ?? mockData}
      initialVersion={options.initialVersion ?? 'v51'}
    />,
  );
}

async function flushEffects() {
  await act(async () => {
    await Promise.resolve();
  });
}

async function flushAsyncWork() {
  await act(async () => {
    await Promise.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

describe('App', () => {
  beforeEach(() => {
    pushMock.mockClear();
    window.history.replaceState({}, '', '/');
    window.localStorage.clear();
    stubGlobal(
      'fetch',
      jest.fn(async (input: string | URL) => {
        const url = String(input);
        if (url.endsWith('/data/v49.json')) {
          return { ok: true, json: async () => mockV49Data } as Response;
        }
        return { ok: true, json: async () => mockData } as Response;
      }),
    );
  });

  afterEach(() => {
    unstubAllGlobals();
    jest.restoreAllMocks();
  });

  it('renders server-provided initial data and same-version modal without fetching the page version', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    await flushEffects();

    await user.click(screen.getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(dialog).toHaveTextContent('空明幻体');
    await flushEffects();

    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/));
  });

  it('uses canonical detail URLs for character cards while preserving modal open behavior', async () => {
    const user = userEvent.setup();
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const openLink = within(linCard).getByRole('link', { name: '查看 林若悠 详情' });

    expect(openLink).toHaveAttribute('href', '/v51/characters/%E6%9E%97%E8%8B%A5%E6%82%A0');

    await user.click(openLink);
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('allows modified character card link clicks to use native browser behavior', async () => {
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

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows loading and passes default wrapper data to the gallery', async () => {
    const deferredV51 = deferredJsonResponse(mockData);
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/data/v51.json')) return deferredV51.responsePromise;
      throw new Error(`Unexpected fetch: ${url}`);
    });

    render(<App />);

    expect(screen.getByText('正在读取人物数据...')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v51\.json$/)));

    await act(async () => {
      deferredV51.resolveResponse();
    });

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
    expect(screen.queryByText('正在读取人物数据...')).not.toBeInTheDocument();
  });

  it('shows wrapper error state when default data load fails', async () => {
    jest.mocked(fetch).mockResolvedValueOnce({ ok: false, status: 503, json: async () => ({}) } as Response);

    render(<App />);

    expect(screen.getByText('正在读取人物数据...')).toBeInTheDocument();
    expect(await screen.findByText('无法加载 data/v51.json: 503')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '重试' })).toBeInTheDocument();
  });

  it('loads and searches characters', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '阵天宗');

    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
  });

  it('does not show result count copy in the page header', async () => {
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText(/共\s*\d+\s*位人物/)).not.toBeInTheDocument();
    expect(screen.queryByText(/当前显示/)).not.toBeInTheDocument();
  });

  it('omits unknown filter options from the filter panel', async () => {
    renderGallery();

    await screen.findByText('林若悠');

    const filterPanel = screen.getByRole('region', { name: '人物筛选' });
    expect(within(filterPanel).queryByRole('checkbox', { name: '未知' })).not.toBeInTheDocument();
    expect(within(filterPanel).queryByRole('group', { name: /未知境界/ })).not.toBeInTheDocument();
  });

  it('places favorites with the result count and reset action in one toolbar row', async () => {
    renderGallery();

    await screen.findByText('林若悠');

    const statusRow = screen.getByLabelText('筛选状态与快捷操作');
    expect(within(statusRow).getByText('2/2 位')).toBeInTheDocument();
    expect(within(statusRow).getByRole('button', { name: '收藏' })).toBeInTheDocument();
    expect(within(statusRow).getByRole('button', { name: /重置/ })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '收藏' })).not.toBeInTheDocument();
  });

  it('adds is-pinned class to the filter panel when scrolled past threshold', async () => {
    renderGallery();
    await screen.findByText('林若悠');

    const filterPanel = screen.getByRole('region', { name: '人物筛选' });
    expect(filterPanel).not.toHaveClass('is-pinned');

    Object.defineProperty(window, 'scrollY', { value: 50, writable: true });
    fireEvent.scroll(window);
    expect(filterPanel).toHaveClass('is-pinned');

    Object.defineProperty(window, 'scrollY', { value: 0, writable: true });
    fireEvent.scroll(window);
    expect(filterPanel).not.toHaveClass('is-pinned');
  });

  it('marks the active filter count separately from the mobile filter button count', async () => {
    const user = userEvent.setup();
    renderGallery();

    await screen.findByText('林若悠');
    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '阵天宗');

    const mobileFilterTrigger = screen.getAllByRole('button', { name: /筛选/ }).find((button) => button.classList.contains('c-filter-panel__mobile-filter-trigger'));

    expect(screen.getByText('1 项筛选')).toHaveClass('c-filter-panel__active-count');
    expect(mobileFilterTrigger).toHaveTextContent('1');
  });

  it('lets filter categories collapse and keeps affiliations collapsed by default', async () => {
    const user = userEvent.setup();
    renderGallery();

    await screen.findByText('林若悠');

    const filterPanel = screen.getByRole('region', { name: '人物筛选' });
    const genderToggle = within(filterPanel).getByRole('button', { name: /性别/ });
    const affiliationToggle = within(filterPanel).getByRole('button', { name: /宗门\/势力/ });

    expect(genderToggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(filterPanel).getByRole('checkbox', { name: '女' })).toBeInTheDocument();

    await user.click(genderToggle);
    expect(genderToggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(filterPanel).queryByRole('checkbox', { name: '女' })).not.toBeInTheDocument();

    expect(affiliationToggle).toHaveAttribute('aria-expanded', 'false');
    expect(within(filterPanel).queryByRole('group', { name: /玄天界势力/ })).not.toBeInTheDocument();

    await user.click(affiliationToggle);
    expect(affiliationToggle).toHaveAttribute('aria-expanded', 'true');
    expect(within(filterPanel).getByRole('group', { name: /玄天界势力/ })).toBeInTheDocument();
  });

  it('treats clearing affiliation filters as selecting no affiliations', async () => {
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

  it('navigates to the selected concrete version when the page version changes', async () => {
    const user = userEvent.setup();
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(getVersionCombobox()).toHaveTextContent('5.1');

    await selectVersion(user, '4.9');

    expect(pushMock).toHaveBeenCalledWith('/v49');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v49'));
  });

  it('normalizes a stored latest preference to the default concrete version', async () => {
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('latest'));
    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    await waitFor(() => {
      expect(JSON.parse(window.localStorage.getItem(VERSION_KEY) ?? 'null')).toBe('v51');
    });
  });

  it('keeps the current page visible while navigating to a new page version', async () => {
    const user = userEvent.setup();
    jest.mocked(fetch).mockImplementation(async () => {
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await selectVersion(user, '4.9');

    expect(screen.queryByText('正在读取人物数据...')).not.toBeInTheDocument();
    expect(screen.getByTestId('character-card-林若悠')).toHaveTextContent('玉灵宫圣女');
    expect(pushMock).toHaveBeenCalledWith('/v49');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v49'));
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
  });

  it('opens a direct share in the shared version without changing the page default version', async () => {
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
    );

    renderGallery();

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(dialog).toHaveTextContent('4.9 林若悠设定');
    expect(getModalVersionTag(dialog)).toHaveTextContent('4.9');
    expect(within(dialog).getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
    expect(dialog).not.toHaveTextContent('分享来自');
    expect(fetch).toHaveBeenCalledWith(expect.stringMatching(/\/data\/v49\.json$/));
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v51'));
  });

  it('opens a fragment share from a version route query', async () => {
    window.history.pushState(
      {},
      '',
      '/v49?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
    );

    renderGallery({ initialData: mockV49Data, initialVersion: 'v49' });

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(getVersionCombobox()).toHaveTextContent('4.9');
    expect(getModalVersionTag(dialog)).toHaveTextContent('4.9');
    expect(window.location.search).toBe('');
  });

  it('returns ordinary modals to the page default version after closing a shared version modal', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49',
    );

    renderGallery();

    const sharedDialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(sharedDialog).toHaveTextContent('4.9 林若悠设定');
    await user.click(within(sharedDialog).getByRole('button', { name: '关闭详情' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const pageCard = await screen.findByTestId('character-card-林若悠');
    await user.click(within(pageCard).getByRole('link', { name: '查看 林若悠 详情' }));

    const ordinaryDialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(ordinaryDialog).toHaveTextContent('空明幻体');
    expect(ordinaryDialog).not.toHaveTextContent('4.9 林若悠设定');
    expect(within(ordinaryDialog).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.png');
    expect(getModalVersionTag(ordinaryDialog)).toHaveTextContent('5.1');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v51'));
  });

  it('renders the version selector as a shadcn select trigger', async () => {
    const user = userEvent.setup();
    renderGallery();

    await screen.findByText('林若悠');

    expect(screen.getByRole('combobox', { name: '版本' })).not.toBeInstanceOf(HTMLSelectElement);

    await user.click(getVersionCombobox());
    const options = await screen.findAllByRole('option');
    expect(options.map((option) => option.textContent)).toEqual(['5.1', '5.0', '4.9']);
  });

  it('keeps the card summary separate from the right-aligned affiliation', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const heading = within(linCard).getByRole('heading', { name: '林若悠' });
    const headingRow = heading.closest('.c-character-card__heading');

    expect(headingRow).not.toBeNull();
    expect(within(headingRow as HTMLElement).getByText('玉灵宫')).toBeInTheDocument();
    expect(within(linCard).getByText('玉灵宫圣女')).toBeInTheDocument();
  });

  it('shows gender as a symbol beside the character name instead of a badge', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    const heading = within(linCard).getByRole('heading', { name: '林若悠' });
    const headingRow = heading.closest('.c-character-card__heading');

    expect(headingRow).not.toBeNull();
    const genderMark = within(headingRow as HTMLElement).getByLabelText('性别：女');
    expect(genderMark).toHaveClass('c-character-card__gender-symbol');
    expect(genderMark).toHaveTextContent('♀');
    expect(within(linCard).queryByText('女')).not.toBeInTheDocument();
    expect(within(linCard).getByText('仙界')).toBeInTheDocument();
    expect(within(linCard).getByText('玄仙初期')).toBeInTheDocument();
  });

  it('disables realm groups that do not match the selected worlds', async () => {
    const user = userEvent.setup();
    renderGallery();

    await screen.findByText('林若悠');

    const worldGroup = screen.getByRole('group', { name: /世界/ });
    await user.click(within(worldGroup).getByRole('checkbox', { name: '玄天界' }));

    const xuantianRealms = screen.getByRole('group', { name: /玄天界境界/ });
    const immortalRealms = screen.getByRole('group', { name: /仙界境界/ });

    expect(within(xuantianRealms).getByRole('checkbox', { name: '合体期' })).toBeDisabled();
    expect(within(immortalRealms).getByRole('checkbox', { name: '玄仙境' })).not.toBeDisabled();
  });

  it('ignores corrupt local storage and uses default version', async () => {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify({}));
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('bad'));

    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.png');
    expect(getVersionCombobox()).toHaveTextContent('5.1');
  });

  it('renders a text avatar when a card image fails to load', async () => {
    renderGallery();

    const linCard = await screen.findByTestId('character-card-林若悠');
    fireEvent.error(within(linCard).getByRole('img', { name: '林若悠' }));

    expect(within(linCard).getByText('林若')).toBeInTheDocument();
  });

  it('hides parenthetical realm notes on character cards', async () => {
    const user = userEvent.setup();
    const dataWithParentheticalRealm = {
      ...mockData,
      characters: [
        {
          ...mockData.characters[0],
          name: '商心慈',
          realm: '凡人（未修炼）',
          realmTier: '凡人' as const,
        },
      ],
    };

    renderGallery({ initialData: dataWithParentheticalRealm });

    const card = await screen.findByTestId('character-card-商心慈');
    expect(within(card).getByText('凡人')).toBeInTheDocument();
    expect(within(card).queryByText('凡人（未修炼）')).not.toBeInTheDocument();

    await user.click(within(card).getByRole('link', { name: '查看 商心慈 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '商心慈' });
    const infoGrid = dialog.querySelector('.c-info-grid');
    expect(infoGrid).not.toBeNull();
    expect(within(infoGrid as HTMLElement).getByText('凡人')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('凡人（未修炼）')).not.toBeInTheDocument();
  });

  it('opens the details modal with close focus and closes it with Escape', async () => {
    const user = userEvent.setup();
    renderGallery();

    const openButton = await screen.findByRole('link', { name: '查看 林若悠 详情' });
    await user.click(openButton);
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();

    expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });

  it('moves modal close out of the header and toggles mobile actions from one drawer button', async () => {
    const user = userEvent.setup();
    renderGallery();

    const openButton = await screen.findByRole('link', { name: '查看 林若悠 详情' });
    await user.click(openButton);
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const header = dialog.querySelector('.c-character-modal__header');
    const content = dialog.querySelector('.c-character-modal__content');
    const drawer = dialog.querySelector('.c-character-modal__action-drawer');
    if (!(header instanceof HTMLElement)) throw new Error('Modal header not found');
    if (!(content instanceof HTMLElement)) throw new Error('Modal content not found');
    if (!(drawer instanceof HTMLElement)) throw new Error('Modal action drawer not found');

    const closeButton = within(dialog).getByRole('button', { name: '关闭详情' });
    const actionToggle = within(dialog).getByRole('button', { name: '更多操作' });

    expect(closeButton).toHaveClass('c-character-modal__close-btn');
    expect(closeButton).toHaveClass('c-character-modal__control-btn');
    expect(actionToggle).toHaveClass('c-character-modal__control-btn');
    expect(header).not.toContainElement(closeButton);
    expect(header).not.toContainElement(actionToggle);
    expect(content).toContainElement(actionToggle);
    expect(content).toContainElement(drawer);
    expect(actionToggle).toHaveAttribute('aria-expanded', 'false');
    expect(drawer).toHaveAttribute('aria-hidden', 'true');
    expect(dialog.querySelector('.c-character-modal__summary')).not.toHaveAttribute('data-actions-open');

    await user.click(actionToggle);

    expect(actionToggle).toHaveAccessibleName('关闭操作菜单');
    expect(actionToggle).toHaveAttribute('aria-expanded', 'true');
    expect(drawer).toHaveAttribute('aria-hidden', 'false');
    expect(dialog.querySelector('.c-character-modal__summary')).not.toHaveAttribute('data-actions-open');
    expect(within(drawer).getByRole('button', { name: '分享' })).toHaveClass('c-character-modal__control-btn');
    expect(within(drawer).getByRole('button', { name: '收藏 林若悠' })).toHaveClass('c-character-modal__control-btn');

    await user.click(within(dialog).getByRole('heading', { name: '林若悠' }));

    expect(within(dialog).getByRole('button', { name: '更多操作' })).toHaveAttribute('aria-expanded', 'false');
    expect(drawer).toHaveAttribute('aria-hidden', 'true');
    expect(dialog.querySelector('.c-character-modal__summary')).not.toHaveAttribute('data-actions-open');
  });

  it('opens a direct fragment share with inline highlight and comment button', async () => {
    const user = userEvent.setup();
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93&message=%E8%BF%99%E6%AE%B5%E5%BE%88%E5%85%B3%E9%94%AE',
    );

    renderGallery();

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');

    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(getModalVersionTag(dialog)).toHaveTextContent('4.9');
    expect(within(dialog).getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
    expect(within(dialog).queryByLabelText('分享片段')).not.toBeInTheDocument();
    expect(sharedHighlight).not.toBeNull();
    expect(sharedHighlight).toHaveTextContent('功法/能力：空明幻体');
    expect(within(dialog).getByRole('button', { name: '分享' })).not.toHaveClass('is-share-fragment-active');
    expect(window.location.search).toBe('');

    const commentButton = within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' });
    await user.click(commentButton);

    const popover = await screen.findByRole('status');
    expect(popover).toHaveTextContent('这段很关键');
    expect(dialog).not.toContainElement(popover);
    expect(sharedHighlight).not.toContainElement(popover);
  });

  it('ignores a direct share payload with latest as an invalid version', async () => {
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=latest',
    );

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.search).toBe('');
    expect(fetch).not.toHaveBeenCalledWith(expect.stringMatching(/\/data\/latest\.json$/));
  });

  it('shows the inline comment button for a fragment share even without a custom message', async () => {
    const user = userEvent.setup();
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93',
    );

    renderGallery();

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');

    expect(sharedHighlight).not.toBeNull();

    await user.click(within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));

    const popover = await screen.findByRole('status');
    expect(popover).toHaveTextContent(DEFAULT_SHARE_MESSAGE);
    expect(popover).not.toHaveTextContent('暂无评论');
  });

  it('highlights a shared fragment that crosses markdown formatting nodes', async () => {
    const user = userEvent.setup();
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E8%BA%AB%E4%BB%BD%EF%BC%9A%E7%8E%89%E7%81%B5%E5%AE%AB%E5%9C%A3%E5%A5%B3&message=%E8%B7%A8%E8%8A%82%E7%82%B9%E7%89%87%E6%AE%B5',
    );

    renderGallery();

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');

    expect(sharedHighlight).not.toBeNull();
    expect(sharedHighlight).toHaveTextContent('身份：玉灵宫圣女');

    await user.click(within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));

    expect(await screen.findByRole('status')).toHaveTextContent('跨节点片段');
  });

  it('preserves a direct fragment share across StrictMode remount while cleaning the URL', async () => {
    window.history.pushState(
      {},
      '',
      '/?name=%E6%9E%97%E8%8B%A5%E6%82%A0&version=v49&rev=2&fragment=%E5%8A%9F%E6%B3%95%2F%E8%83%BD%E5%8A%9B%EF%BC%9A%E7%A9%BA%E6%98%8E%E5%B9%BB%E4%BD%93&message=%E8%BF%99%E6%AE%B5%E5%BE%88%E5%85%B3%E9%94%AE',
    );

    render(
      <StrictMode>
        <GalleryClient initialData={mockData} initialVersion="v51" />
      </StrictMode>,
    );

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });

    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(getModalVersionTag(dialog)).toHaveTextContent('4.9');
    expect(within(dialog).getByRole('combobox', { name: '详情版本' })).toHaveTextContent('4.9');
    expect(within(dialog).queryByLabelText('分享片段')).not.toBeInTheDocument();
    expect(sharedHighlight).not.toBeNull();
    expect(sharedHighlight).toHaveTextContent('功法/能力：空明幻体');
    expect(within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' })).toBeInTheDocument();
    expect(window.location.search).toBe('');
  });

  it('opens a short fragment share by resolving the stored payload without exposing the message in the URL', async () => {
    const user = userEvent.setup();
    window.history.pushState({}, '', '/?share=frag123xyz');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v49',
            rev: 2,
            message: '这段很关键',
            fragment: '功法/能力：空明幻体',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.endsWith('/data/v49.json')) {
        return {
          ok: true,
          json: async () => mockV49Data,
        } as Response;
      }

      return {
        ok: true,
        json: async () => mockData,
      } as Response;
    });

    renderGallery();

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const sharedHighlight = dialog.querySelector('.c-shared-fragment-highlight');
    expect(within(dialog).queryByLabelText('分享片段')).not.toBeInTheDocument();
    expect(sharedHighlight).not.toBeNull();
    expect(sharedHighlight).toHaveTextContent('功法/能力：空明幻体');
    expect(window.location.search).toBe('');
    expect(window.location.href).not.toContain('这段很关键');

    await user.click(within(sharedHighlight as HTMLElement).getByRole('button', { name: '查看分享评论' }));

    expect(await screen.findByRole('status')).toHaveTextContent('这段很关键');
  });

  it('keeps a short-share URL retryable when payload resolution fails transiently', async () => {
    window.history.pushState({}, '', '/?share=frag123xyz');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        throw new Error('temporary share outage');
      }

      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(window.location.search).toBe('?share=frag123xyz');
  });

  it('does not re-resolve a short share while loading shared-version modal data', async () => {
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    window.history.pushState({}, '', '/?share=frag123xyz');
    const deferredV49 = deferredJsonResponse(mockV49Data);

    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v49',
            rev: 2,
            fragment: '功法/能力：空明幻体',
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      }
      if (url.endsWith('/data/v49.json')) return deferredV49.responsePromise;
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(jest.mocked(fetch).mock.calls.filter(([input]) => String(input) === '/api/share?id=frag123xyz&format=json')).toHaveLength(1);

    deferredV49.resolveResponse();
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toHaveTextContent('4.9 林若悠设定');
  });

  it('does not reuse stale short share params after shared-version modal data fails', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    window.history.pushState({}, '', '/?share=frag123xyz');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v49',
            rev: 2,
            fragment: '功法/能力：空明幻体',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.endsWith('/data/v49.json')) {
        throw new Error('v49 unavailable');
      }
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('v49 unavailable');

    await selectVersion(user, '5.0');

    expect(pushMock).toHaveBeenCalledWith('/v50');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v50'));
    expect(jest.mocked(fetch).mock.calls.filter(([input]) => String(input) === '/api/share?id=frag123xyz&format=json')).toHaveLength(1);
  });

  it('does not open a stale shared modal when page version navigation starts during shared modal loading', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    window.history.pushState({}, '', '/?share=frag123xyz');
    const deferredV50 = deferredJsonResponse(mockV50Data);

    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=frag123xyz&format=json') {
        return new Response(
          JSON.stringify({
            name: '林若悠',
            version: 'v50',
            rev: 2,
            fragment: '功法/能力：空明幻体',
          }),
          {
            status: 200,
            headers: { 'Content-Type': 'application/json' },
          },
        );
      }
      if (url.endsWith('/data/v50.json')) return deferredV50.responsePromise;
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    await waitFor(() => expect(fetch).toHaveBeenCalledWith('/api/share?id=frag123xyz&format=json'));

    await selectVersion(user, '4.9');

    expect(pushMock).toHaveBeenCalledWith('/v49');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v49'));
    expect(jest.mocked(fetch).mock.calls.filter(([input]) => String(input) === '/api/share?id=frag123xyz&format=json')).toHaveLength(1);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    deferredV50.resolveResponse();
    await flushAsyncWork();

    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('shows an expired-short-link toast on the homepage landing', async () => {
    window.history.pushState({}, '', '/?shareExpired=1');

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('分享链接已过期');
    expect(window.location.search).toBe('');
  });

  it('shows an expired-short-link toast when the stored payload has expired', async () => {
    window.history.pushState({}, '', '/?share=expired1');
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url === '/api/share?id=expired1&format=json') {
        return new Response(JSON.stringify({ error: 'Share expired', expired: true }), {
          status: 410,
          headers: { 'Content-Type': 'application/json' },
        });
      }

      return {
        ok: true,
        json: async () => mockData,
      } as Response;
    });

    renderGallery();

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(await screen.findByRole('status')).toHaveTextContent('分享链接已过期');
    expect(window.location.search).toBe('');
  });

  it('locks page scrolling while the details modal is open', async () => {
    const user = userEvent.setup();
    renderGallery();

    const openButton = await screen.findByRole('link', { name: '查看 林若悠 详情' });
    expect(document.body.style.overflow).toBe('');

    await user.click(openButton);
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(document.body.style.overflow).toBe('hidden');
    expect(document.body.style.position).toBe('fixed');
    expect(document.body.style.width).toBe('100%');

    await user.keyboard('{Escape}');
    expect(document.body.style.overflow).toBe('');
    expect(document.body.style.position).toBe('');
    expect(document.body.style.width).toBe('');
  });

  it('toggles character favorite status within the details modal', async () => {
    const user = userEvent.setup();
    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    const cardFavBtn = within(card).getByRole('button', { name: '收藏 林若悠' });
    expect(cardFavBtn).toBeInTheDocument();

    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });

    const modalFavBtn = within(dialog).getByRole('button', { name: '收藏 林若悠' });
    expect(modalFavBtn).toBeInTheDocument();

    await user.click(modalFavBtn);

    expect(within(dialog).getByRole('button', { name: '取消收藏 林若悠' })).toBeInTheDocument();

    await user.keyboard('{Escape}');

    expect(within(card).getByRole('button', { name: '取消收藏 林若悠' })).toBeInTheDocument();
  });

  it('uses the modal version tag beside the character name as the version selector', async () => {
    const user = userEvent.setup();
    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const heading = within(dialog).getByRole('heading', { name: '林若悠' });
    const titleRow = dialog.querySelector('.c-character-modal__title-row');
    const versionTag = getModalVersionTag(dialog);
    const versionSelector = within(dialog).getByRole('combobox', { name: '详情版本' });

    expect(titleRow).toContainElement(heading);
    expect(titleRow).toContainElement(versionTag);
    expect(versionSelector).toBe(versionTag);
    expect(versionTag).toHaveTextContent('5.1');
    expect(dialog.querySelector('.c-image-version-control')).not.toBeInTheDocument();
  });

  it('switches versions inside the modal without changing page version or local storage', async () => {
    const user = userEvent.setup();
    window.localStorage.setItem(VERSION_KEY, JSON.stringify('v51'));
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/data/v49.json')) return { ok: true, json: async () => mockV49Data } as Response;
      if (url.endsWith('/data/v50.json')) return { ok: true, json: async () => mockV50Data } as Response;
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const modalVersion = within(dialog).getByRole('combobox', { name: '详情版本' });
    expect(modalVersion).toHaveTextContent('5.1');

    await user.click(modalVersion);
    await user.click(await screen.findByRole('option', { name: '5.0' }));

    const switchedDialog = await screen.findByRole('dialog', { name: '林若悠' });
    await waitFor(() => expect(switchedDialog).toHaveTextContent('5.0 林若悠设定'));
    expect(getModalVersionTag(switchedDialog)).toHaveTextContent('5.0');
    expect(within(switchedDialog).getByRole('combobox', { name: '详情版本' })).toHaveTextContent('5.0');
    expect(getVersionCombobox()).toHaveTextContent('5.1');
    expect(window.localStorage.getItem(VERSION_KEY)).toBe(JSON.stringify('v51'));
    expect(screen.getByTestId('character-card-林若悠')).toHaveTextContent('玉灵宫圣女');
    expect(within(screen.getByTestId('character-card-林若悠')).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.png');
  });

  it('shows an in-modal unavailable state when the current character is missing in a modal version', async () => {
    const user = userEvent.setup();
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/data/v50.json')) {
        return {
          ok: true,
          json: async () => ({
            ...mockV50Data,
            characters: [],
          }),
        } as Response;
      }
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    await user.click(within(dialog).getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '5.0' }));

    const stateDialog = await screen.findByRole('dialog', { name: '林若悠' });
    expect(await within(stateDialog).findByRole('status')).toHaveTextContent('该人物在此版本不可用');
    expect(getModalVersionTag(stateDialog)).toHaveTextContent('5.0');
    expect(within(stateDialog).getByRole('combobox', { name: '详情版本' })).toHaveTextContent('5.0');
    expect(getVersionCombobox()).toHaveTextContent('5.1');
  });

  it('traps keyboard focus inside an in-modal version state', async () => {
    const user = userEvent.setup();
    jest.mocked(fetch).mockImplementation(async (input) => {
      const url = String(input);
      if (url.endsWith('/data/v50.json')) {
        return {
          ok: true,
          json: async () => ({
            ...mockV50Data,
            characters: [],
          }),
        } as Response;
      }
      return { ok: true, json: async () => mockData } as Response;
    });

    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    await user.click(within(dialog).getByRole('combobox', { name: '详情版本' }));
    await user.click(await screen.findByRole('option', { name: '5.0' }));

    const stateDialog = await screen.findByRole('dialog', { name: '林若悠' });
    const closeButton = within(stateDialog).getByRole('button', { name: '关闭详情' });
    const stateVersion = within(stateDialog).getByRole('combobox', { name: '详情版本' });

    expect(closeButton).toHaveFocus();

    await user.tab();
    expect(stateVersion).toHaveFocus();

    await user.tab({ shift: true });
    expect(closeButton).toHaveFocus();
  });

  it('renders only base metadata cards before markdown details', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const infoGrid = dialog.querySelector('.c-info-grid');
    expect(infoGrid).not.toBeNull();
    expect(within(infoGrid as HTMLElement).getByText('别名')).toBeInTheDocument();
    const aliasCard = infoGrid?.querySelector('.c-info-grid__alias');
    expect(aliasCard).toBeInstanceOf(HTMLElement);
    expect(aliasCard).not.toHaveClass('c-info-grid__alias--has-toggle');
    expect(within(infoGrid as HTMLElement).getByText('性别')).toBeInTheDocument();
    expect(within(dialog).getByText('女')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('世界')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('宗门/势力')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('境界')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('启用状态')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('身份')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('职位')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('种族')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '性格' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '功法/能力' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '事迹' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '原始设定' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '角色信息' })).toBeInTheDocument();
    expect(within(dialog).getByText('功法/能力：空明幻体')).toBeInTheDocument();
  });

  it('uses the modal header share button for desktop text selection shares', async () => {
    const user = userEvent.setup();
    const writeText = jest.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const shareButton = within(dialog).getByRole('button', { name: '分享' });
    expect(shareButton).not.toHaveClass('is-share-fragment-active');

    const selectedTextElement = within(dialog).getByText('功法/能力：空明幻体');
    const selectedTextNode = selectedTextElement.firstChild ?? selectedTextElement;
    jest.spyOn(window, 'getSelection').mockReturnValue({
      rangeCount: 1,
      isCollapsed: false,
      toString: () => '功法/能力：空明幻体',
      getRangeAt: () => ({
        startContainer: selectedTextNode,
        endContainer: selectedTextNode,
      }),
    } as unknown as Selection);

    fireEvent.mouseUp(selectedTextElement.closest('.c-character-modal__markdown-section') as HTMLElement);

    await waitFor(() => {
      expect(within(dialog).getByRole('button', { name: '分享选中设定片段' })).toHaveClass('is-share-fragment-active');
    });

    jest.mocked(fetch).mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'frag123xyz',
          url: 'https://example.test/share/frag123xyz',
        }),
        {
          status: 201,
          headers: { 'Content-Type': 'application/json' },
        },
      ),
    );

    await user.click(within(dialog).getByRole('button', { name: '分享选中设定片段' }));
    expect(screen.getByLabelText('选中的设定片段')).toHaveTextContent('功法/能力：空明幻体');
    expect(screen.getByRole('button', { name: '关闭分享弹窗' })).toHaveClass('c-share-dialog__close-btn');
    expect(screen.getByRole('button', { name: '关闭分享弹窗' })).not.toHaveClass('c-character-modal__close-btn');
    await user.click(screen.getByRole('button', { name: '分享到 Discord 并复制链接' }));

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('[林若悠 的角色设定片段 - 《道渊》人物小全](https://example.test/share/frag123xyz)'));
    expect(fetch).toHaveBeenLastCalledWith(
      '/api/share',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: '林若悠',
          version: 'v51',
          rev: 2,
          fragment: '功法/能力：空明幻体',
        }),
      }),
    );
  });

  it('correctly parses and renders non-standard bold syntax and list bullets', async () => {
    const user = userEvent.setup();
    const dataWithNonStandardMarkdown = {
      ...mockData,
      characters: [
        {
          ...mockData.characters[0],
          name: '龙傲飞',
          rawText: [
            '角色信息',
            '**名称:** 龙傲飞',
            '**职位:** 散修 / 天命之子',
            '**境界:** 金丹初期',
            '角色外观',
            '**外貌描述:**',
            '相貌算不上顶尖英俊，但棱角分明。',
            '功法/能力',
            '**血脉:** 真龙血脉 (稀薄，但正在觉醒)',
            '**替死之术:**可使用一具替死傀儡',
          ].join('\n'),
        },
      ],
    };

    renderGallery({ initialData: dataWithNonStandardMarkdown });

    const card = await screen.findByTestId('character-card-龙傲飞');
    await user.click(within(card).getByRole('link', { name: '查看 龙傲飞 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '龙傲飞' });

    const nameLabel = within(dialog).getByText('名称:');
    expect(nameLabel.tagName).toBe('STRONG');
    expect(nameLabel.closest('li')).toBeNull();

    const descLabel = within(dialog).getByText('外貌描述:');
    expect(descLabel.tagName).toBe('STRONG');
    expect(descLabel.closest('li')).toBeNull();
  });

  it('renders a text avatar when a modal image fails to load', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    fireEvent.error(within(dialog).getByRole('img', { name: '林若悠' }));

    expect(within(dialog).getByText('林若')).toBeInTheDocument();
  });

  it('caps wide modal images to the desktop media aspect range', async () => {
    const user = userEvent.setup();
    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const modalMedia = dialog.querySelector<HTMLElement>('.c-character-modal__media');
    const image = within(dialog).getByRole('img', { name: '林若悠' });

    Object.defineProperty(image, 'naturalWidth', { value: 1536, configurable: true });
    Object.defineProperty(image, 'naturalHeight', { value: 1024, configurable: true });
    fireEvent.load(image);

    expect(modalMedia).not.toBeNull();
    expect(modalMedia).toHaveStyle({ '--modal-media-aspect': '0.78' });
    expect(modalMedia).toHaveStyle({ '--modal-image-aspect': '1.5' });
    expect(modalMedia).toHaveStyle({ '--modal-image-height-ratio': '0.667' });
  });

  it('collapses the mobile modal only after the name and metadata cards pass the anchor', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    const user = userEvent.setup();

    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLElement>('.c-character-modal__content');
    const summary = dialog.querySelector<HTMLElement>('.c-character-modal__summary');

    expect(content).not.toBeNull();
    expect(summary).not.toBeNull();

    Object.defineProperty(summary, 'offsetHeight', { value: 220, configurable: true });

    Object.defineProperty(content as HTMLElement, 'scrollTop', { value: 120, configurable: true, writable: true });
    fireEvent.scroll(content as HTMLElement);

    expect(dialog).not.toHaveClass('is-collapsed');

    Object.defineProperty(content as HTMLElement, 'scrollTop', { value: 220, configurable: true, writable: true });
    fireEvent.scroll(content as HTMLElement);

    expect(dialog).toHaveClass('is-collapsed');
    expect(dialog).toHaveFocus();

    Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
  });

  it('snaps the mobile details view to the metadata anchor after collapsing', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    const user = userEvent.setup();

    renderGallery();

    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });
    const content = dialog.querySelector<HTMLElement>('.c-character-modal__content');
    const summary = dialog.querySelector<HTMLElement>('.c-character-modal__summary');

    expect(content).not.toBeNull();
    expect(summary).not.toBeNull();

    Object.defineProperty(summary, 'offsetHeight', { value: 220, configurable: true });

    let scrollTop = 220;
    const scrollTo = jest.fn((options: ScrollToOptions) => {
      if (typeof options.top === 'number') {
        scrollTop = options.top;
      }
    });
    Object.defineProperty(content as HTMLElement, 'scrollTop', {
      configurable: true,
      get: () => scrollTop,
      set: (value) => {
        scrollTop = value;
      },
    });
    Object.defineProperty(content as HTMLElement, 'scrollTo', { configurable: true, value: scrollTo });

    fireEvent.scroll(content as HTMLElement);

    await waitFor(() => expect(dialog).toHaveClass('is-collapsed'));
    await waitFor(() => expect(scrollTo).toHaveBeenCalled());
    expect(scrollTop).toBe(220);

    Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
  });

  it('uses a reversed media transition when returning the mobile modal to the first anchor', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    const user = userEvent.setup();

    try {
      renderGallery();

      await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
      const dialog = await screen.findByRole('dialog', { name: '林若悠' });
      const content = dialog.querySelector<HTMLElement>('.c-character-modal__content');
      const summary = dialog.querySelector<HTMLElement>('.c-character-modal__summary');

      expect(content).not.toBeNull();
      expect(summary).not.toBeNull();

      Object.defineProperty(summary, 'offsetHeight', { value: 220, configurable: true });

      let scrollTop = 220;
      Object.defineProperty(content as HTMLElement, 'scrollTop', {
        configurable: true,
        get: () => scrollTop,
        set: (value) => {
          scrollTop = value;
        },
      });

      fireEvent.scroll(content as HTMLElement);

      await waitFor(() => expect(dialog).toHaveClass('is-collapsed'));

      // Wait for the collapse transition and guard to complete
      await act(async () => {
        await new Promise((resolve) => setTimeout(resolve, 870));
      });

      scrollTop = 0;
      fireEvent.scroll(content as HTMLElement);

      await waitFor(() => expect(dialog).not.toHaveClass('is-collapsed'));
      expect(dialog).toHaveClass('is-expanding');
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
    }
  });

  it('opens and closes the image preview overlay, and manages keyboard Escape / focus trap', async () => {
    const user = userEvent.setup();
    renderGallery();

    // Open character details modal
    await user.click(await screen.findByRole('link', { name: '查看 林若悠 详情' }));
    const dialog = await screen.findByRole('dialog', { name: '林若悠' });

    // Verify trigger is present and clickable
    const previewTrigger = within(dialog).getByRole('button', { name: '预览 林若悠 大图' });
    expect(previewTrigger).toBeInTheDocument();

    // Click trigger to open preview
    await user.click(previewTrigger);

    // Verify preview overlay is open
    const previewDialog = screen.getByRole('dialog', { name: '林若悠 图片预览' });
    expect(previewDialog).toBeInTheDocument();

    // Verify focus is set to the close preview button
    const closePreviewBtn = within(previewDialog).getByRole('button', { name: '关闭预览' });
    expect(closePreviewBtn).toHaveFocus();

    // Press Escape to close preview
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '林若悠 图片预览' })).not.toBeInTheDocument();

    // Focus should be restored to the preview trigger button
    expect(previewTrigger).toHaveFocus();

    // Open it again to test clicking background to close
    await user.click(previewTrigger);
    const previewDialog2 = screen.getByRole('dialog', { name: '林若悠 图片预览' });
    expect(previewDialog2).toBeInTheDocument();

    // Click the background to close
    fireEvent.mouseDown(previewDialog2);
    expect(screen.queryByRole('dialog', { name: '林若悠 图片预览' })).not.toBeInTheDocument();
    expect(previewTrigger).toHaveFocus();

    // Open it again to test Escape close sequence
    await user.click(previewTrigger);
    expect(screen.getByRole('dialog', { name: '林若悠 图片预览' })).toBeInTheDocument();

    // First escape closes preview
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: '林若悠 图片预览' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();

    // Second escape closes modal
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('truncates long alias lists and toggles full visibility on button click', async () => {
    const user = userEvent.setup();
    const dataWithLongAliases = {
      ...mockData,
      characters: [
        {
          ...mockData.characters[0],
          name: '冰凤',
          aliases: [
            '大周帝后',
            '凤仪宫主',
            '九天玄凤金红色凤袍',
            '面若银盘',
            '目似水杏',
            '凤羽花钿',
            '《天风涅槃经》'
          ],
        },
      ],
    };

    renderGallery({ initialData: dataWithLongAliases });

    const card = await screen.findByTestId('character-card-冰凤');
    await user.click(within(card).getByRole('link', { name: '查看 冰凤 详情' }));

    const dialog = await screen.findByRole('dialog', { name: '冰凤' });
    const infoGrid = dialog.querySelector('.c-info-grid');
    expect(infoGrid).not.toBeNull();
    const aliasCard = infoGrid?.querySelector('.c-info-grid__alias');
    expect(aliasCard).toBeInstanceOf(HTMLElement);
    expect(aliasCard).toHaveClass('c-info-grid__alias--has-toggle');

    // Should be truncated initially: should display the first few but not all, and should show '展开' button
    expect(within(infoGrid as HTMLElement).getByText('大周帝后、凤仪宫主、九天玄凤金红色凤袍')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('面若银盘')).not.toBeInTheDocument();

    const toggleBtn = within(infoGrid as HTMLElement).getByRole('button', { name: '展开' });
    expect(toggleBtn).toBeInTheDocument();

    // Click '展开' to show all aliases
    await user.click(toggleBtn);
    expect(within(infoGrid as HTMLElement).getByText('大周帝后、凤仪宫主、九天玄凤金红色凤袍、面若银盘、目似水杏、凤羽花钿、《天风涅槃经》')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByRole('button', { name: '收起' })).toBeInTheDocument();

    // Click '收起' to collapse again
    await user.click(within(infoGrid as HTMLElement).getByRole('button', { name: '收起' }));
    expect(within(infoGrid as HTMLElement).getByText('大周帝后、凤仪宫主、九天玄凤金红色凤袍')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('面若银盘')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByRole('button', { name: '展开' })).toBeInTheDocument();
  });

  const sleep = async (ms: number) => {
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, ms));
    });
  };

  it('navigates through characters using next/prev buttons and keyboard arrow keys', async () => {
    const user = userEvent.setup();
    renderGallery();

    const card = await screen.findByTestId('character-card-林若悠');
    await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();

    const nextBtn = screen.getAllByRole('button', { name: '下一个角色' });
    const prevBtn = screen.getAllByRole('button', { name: '上一个角色' });

    expect(nextBtn).toHaveLength(2);
    expect(prevBtn).toHaveLength(2);

    await user.click(nextBtn[0]);
    expect(await screen.findByRole('dialog', { name: '乔梦玉' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: '林若悠' })).not.toBeInTheDocument();

    await sleep(300);
    await user.click(nextBtn[0]);
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();

    await sleep(300);
    await user.keyboard('{ArrowRight}');
    expect(await screen.findByRole('dialog', { name: '乔梦玉' })).toBeInTheDocument();

    await sleep(300);
    await user.keyboard('{ArrowLeft}');
    expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
  });

  it('navigates on mobile using horizontal swipe gestures', async () => {
    const originalWidth = window.innerWidth;
    Object.defineProperty(window, 'innerWidth', { value: 390, configurable: true });
    const user = userEvent.setup();

    try {
      renderGallery();

      const card = await screen.findByTestId('character-card-林若悠');
      await user.click(within(card).getByRole('link', { name: '查看 林若悠 详情' }));

      const dialog = await screen.findByRole('dialog', { name: '林若悠' });
      expect(dialog).toBeInTheDocument();

      // Swipe left (next character: should go to 乔梦玉)
      fireEvent.touchStart(dialog, { touches: [{ clientX: 200, clientY: 100 }] });
      fireEvent.touchMove(dialog, { touches: [{ clientX: 50, clientY: 100 }] });
      fireEvent.touchEnd(dialog, { changedTouches: [{ clientX: 50, clientY: 100 }] });

      expect(await screen.findByRole('dialog', { name: '乔梦玉' })).toBeInTheDocument();

      await sleep(300);

      const dialog2 = screen.getByRole('dialog', { name: '乔梦玉' });
      // Swipe right (prev character: should go to 林若悠)
      fireEvent.touchStart(dialog2, { touches: [{ clientX: 100, clientY: 100 }] });
      fireEvent.touchMove(dialog2, { touches: [{ clientX: 250, clientY: 100 }] });
      fireEvent.touchEnd(dialog2, { changedTouches: [{ clientX: 250, clientY: 100 }] });

      expect(await screen.findByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    } finally {
      Object.defineProperty(window, 'innerWidth', { value: originalWidth, configurable: true });
    }
  });
});
