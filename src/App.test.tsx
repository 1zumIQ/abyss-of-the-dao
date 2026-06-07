import { fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

const FAVORITES_KEY = 'daoyuan_character_gallery_favorites';
const IMAGE_VERSION_KEY = 'daoyuan_character_gallery_image_version';

const mockData = {
  schemaVersion: 1,
  sourceVersion: '5.0',
  generatedAt: '2026-06-08T00:00:00.000Z',
  stats: {
    sourceEntries: 2,
    characterCount: 2,
    imageCount49: 1,
    imageCount50: 2,
    excludedEntries: 0,
    namelessCount: 0,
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
      race: '人族',
      appearance: '墨黑软发',
      personality: '天然呆',
      ability: '空明幻体',
      deeds: '误入上古穷奇巢穴',
      rawText: ['## 角色信息', '**姓名**：林若悠', '**性格**：天然呆', '- 功法/能力：空明幻体'].join('\n'),
      images: { v49: 'old-lin.png', v50: 'new-lin.png' },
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
      race: '人族',
      appearance: '身形颀长清瘦',
      personality: '',
      ability: '',
      deeds: '',
      rawText: '乔梦玉 阵天宗',
      images: { v49: '', v50: 'qiao.png' },
    },
  ],
};

function getImageVersionCombobox(): HTMLElement {
  return screen.getByRole('combobox', { name: '图片版本' });
}

async function selectImageVersion(user: ReturnType<typeof userEvent.setup>, label: string) {
  await user.click(getImageVersionCombobox());
  await user.click(await screen.findByRole('option', { name: label }));
}

describe('App', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: true,
        json: async () => mockData,
      })),
    );
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('loads and searches characters', async () => {
    const user = userEvent.setup();
    render(<App />);

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();

    await user.type(screen.getByRole('searchbox', { name: '搜索人物' }), '阵天宗');

    expect(screen.queryByText('林若悠')).not.toBeInTheDocument();
    expect(screen.getByText('乔梦玉')).toBeInTheDocument();
  });

  it('does not show result count copy in the page header', async () => {
    render(<App />);

    expect(await screen.findByText('林若悠')).toBeInTheDocument();
    expect(screen.queryByText(/共\s*\d+\s*位人物/)).not.toBeInTheDocument();
    expect(screen.queryByText(/当前显示/)).not.toBeInTheDocument();
  });

  it('toggles image versions and falls back when the selected version is missing', async () => {
    const user = userEvent.setup();
    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'new-lin.png');
    expect(getImageVersionCombobox()).toHaveTextContent('5.0');

    await selectImageVersion(user, '4.9');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'old-lin.png');
    expect(getImageVersionCombobox()).toHaveTextContent('4.9');

    const qiaoCard = screen.getByTestId('character-card-乔梦玉');
    expect(within(qiaoCard).getByRole('img', { name: '乔梦玉' })).toHaveAttribute('src', 'qiao.png');
  });

  it('renders the image version selector as a shadcn select trigger', async () => {
    render(<App />);

    await screen.findByText('林若悠');

    expect(screen.getByRole('combobox', { name: '图片版本' })).not.toBeInstanceOf(HTMLSelectElement);
  });

  it('disables realm groups that do not match the selected worlds', async () => {
    const user = userEvent.setup();
    render(<App />);

    await screen.findByText('林若悠');

    const worldGroup = screen.getByRole('group', { name: /世界/ });
    await user.click(within(worldGroup).getByRole('checkbox', { name: '玄天界' }));
    await user.click(within(worldGroup).getByRole('checkbox', { name: '未知' }));

    const xuantianRealms = screen.getByRole('group', { name: /玄天界境界/ });
    const immortalRealms = screen.getByRole('group', { name: /仙界境界/ });

    expect(within(xuantianRealms).getByRole('checkbox', { name: '合体期' })).toBeDisabled();
    expect(within(immortalRealms).getByRole('checkbox', { name: '玄仙境' })).not.toBeDisabled();
  });

  it('ignores corrupt local storage and uses default image version', async () => {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify({}));
    window.localStorage.setItem(IMAGE_VERSION_KEY, JSON.stringify('bad'));

    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'new-lin.png');
    expect(getImageVersionCombobox()).toHaveTextContent('5.0');
  });

  it('renders a text avatar when a card image fails to load', async () => {
    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    fireEvent.error(within(linCard).getByRole('img', { name: '林若悠' }));

    expect(within(linCard).getByText('林若')).toBeInTheDocument();
  });

  it('hides parenthetical realm notes on character cards', async () => {
    const user = userEvent.setup();
    vi.mocked(fetch).mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        ...mockData,
        characters: [
          {
            ...mockData.characters[0],
            name: '商心慈',
            realm: '凡人（未修炼）',
            realmTier: '凡人',
          },
        ],
      }),
    } as Response);

    render(<App />);

    const card = await screen.findByTestId('character-card-商心慈');
    expect(within(card).getByText('凡人')).toBeInTheDocument();
    expect(within(card).queryByText('凡人（未修炼）')).not.toBeInTheDocument();

    await user.click(within(card).getByRole('button', { name: '查看 商心慈 详情' }));
    const infoGrid = screen.getByRole('dialog', { name: '商心慈' }).querySelector('.info-grid');
    expect(infoGrid).not.toBeNull();
    expect(within(infoGrid as HTMLElement).getByText('凡人')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('凡人（未修炼）')).not.toBeInTheDocument();
  });

  it('opens the details modal with close focus and closes it with Escape', async () => {
    const user = userEvent.setup();
    render(<App />);

    const openButton = await screen.findByRole('button', { name: '查看 林若悠 详情' });
    await user.click(openButton);
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByText('原始设定')).toBeInTheDocument();

    expect(screen.getByRole('button', { name: '关闭详情' })).toHaveFocus();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(openButton).toHaveFocus();
  });

  it('renders only base metadata cards before markdown details', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: '查看 林若悠 详情' }));

    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    const infoGrid = dialog.querySelector('.info-grid');
    expect(infoGrid).not.toBeNull();
    expect(within(infoGrid as HTMLElement).getByText('别名')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('性别')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('世界')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('宗门/势力')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('境界')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).getByText('启用状态')).toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('身份')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('职位')).not.toBeInTheDocument();
    expect(within(infoGrid as HTMLElement).queryByText('种族')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '性格' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '功法/能力' })).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('heading', { name: '事迹' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '原始设定' })).toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: '角色信息' })).toBeInTheDocument();
    expect(within(dialog).getByText('功法/能力：空明幻体')).toBeInTheDocument();
  });

  it('renders a text avatar when a modal image fails to load', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: '查看 林若悠 详情' }));
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    fireEvent.error(within(dialog).getByRole('img', { name: '林若悠' }));

    expect(within(dialog).getByText('林若')).toBeInTheDocument();
  });
});
