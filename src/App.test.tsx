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
      rawText: '姓名 林若悠 玉灵宫圣女',
      images: { v49: 'old-lin.png', v50: 'new-lin.png' },
    },
    {
      id: 2,
      name: '乔梦玉',
      aliases: ['阵天宗宗主'],
      enabled: true,
      sourceComment: '人物详情：乔梦玉',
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

  it('toggles image versions and falls back when the selected version is missing', async () => {
    const user = userEvent.setup();
    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'new-lin.png');
    expect(screen.getByRole('button', { name: '使用 5.0 图片' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: '使用 4.9 图片' })).toHaveAttribute('aria-pressed', 'false');

    await user.click(screen.getByRole('button', { name: '使用 4.9 图片' }));
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'old-lin.png');
    expect(screen.getByRole('button', { name: '使用 5.0 图片' })).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByRole('button', { name: '使用 4.9 图片' })).toHaveAttribute('aria-pressed', 'true');

    const qiaoCard = screen.getByTestId('character-card-乔梦玉');
    expect(within(qiaoCard).getByRole('img', { name: '乔梦玉' })).toHaveAttribute('src', 'qiao.png');
  });

  it('ignores corrupt local storage and uses default image version', async () => {
    window.localStorage.setItem(FAVORITES_KEY, JSON.stringify({}));
    window.localStorage.setItem(IMAGE_VERSION_KEY, JSON.stringify('bad'));

    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'new-lin.png');
    expect(screen.getByRole('button', { name: '使用 5.0 图片' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('renders a text avatar when a card image fails to load', async () => {
    render(<App />);

    const linCard = await screen.findByTestId('character-card-林若悠');
    fireEvent.error(within(linCard).getByRole('img', { name: '林若悠' }));

    expect(within(linCard).getByText('林若')).toBeInTheDocument();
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

  it('renders a text avatar when a modal image fails to load', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: '查看 林若悠 详情' }));
    const dialog = screen.getByRole('dialog', { name: '林若悠' });
    fireEvent.error(within(dialog).getByRole('img', { name: '林若悠' }));

    expect(within(dialog).getByText('林若')).toBeInTheDocument();
  });
});
