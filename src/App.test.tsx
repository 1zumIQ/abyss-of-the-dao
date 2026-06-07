import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { App } from './App';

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

    await user.click(screen.getByRole('button', { name: '使用 4.9 图片' }));
    expect(within(linCard).getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'old-lin.png');

    const qiaoCard = screen.getByTestId('character-card-乔梦玉');
    expect(within(qiaoCard).getByRole('img', { name: '乔梦玉' })).toHaveAttribute('src', 'qiao.png');
  });

  it('opens and closes the details modal', async () => {
    const user = userEvent.setup();
    render(<App />);

    await user.click(await screen.findByRole('button', { name: '查看 林若悠 详情' }));
    expect(screen.getByRole('dialog', { name: '林若悠' })).toBeInTheDocument();
    expect(screen.getByText('原始设定')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '关闭详情' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});
