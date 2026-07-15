import { render, screen } from '@testing-library/react';
import type { CharacterRecord } from '@/modules/catalog/character/domain';
import { CharacterDetailView } from './CharacterDetailView';

const character = {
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
  rawText: '## 角色信息\n**身份**：玉灵宫圣女\n**能力**：空明幻体\n相关人物：乔梦玉',
  image: 'fresh-lin.png',
} satisfies CharacterRecord;

const qiao = {
  ...character,
  id: 2,
  name: '乔梦玉',
  aliases: [],
  rawText: '乔梦玉',
  image: '',
} satisfies CharacterRecord;

describe('CharacterDetailView', () => {
  it('renders the standalone character detail page without browser-only modal behavior', () => {
    render(<CharacterDetailView character={character} version="v51" navigationCharacters={[character, qiao]} />);

    const page = screen.getByRole('main', { name: '林若悠 详情页' });
    expect(page).toHaveClass('c-character-detail');
    expect(page.querySelector('.c-character-detail__shell')).toBeInTheDocument();
    expect(page.querySelector('.c-character-detail__hero')).toBeInTheDocument();
    expect(page.querySelector('.c-character-detail__portrait-panel')).toBeInTheDocument();
    expect(page.querySelector('.c-character-detail__reader-panel')).toBeInTheDocument();

    expect(screen.getByRole('heading', { name: '林若悠', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('img', { name: '林若悠' })).toHaveAttribute('src', 'fresh-lin.png');
    expect(screen.getAllByText('5.1').length).toBeGreaterThan(0);
    expect(screen.getAllByText('玉灵宫圣女').length).toBeGreaterThan(0);
    expect(screen.getAllByText('玄仙初期').length).toBeGreaterThan(0);
    expect(screen.getByText(/空明幻体/)).toBeInTheDocument();
    const likeButton = screen.getByRole('button', { name: '为 林若悠 点赞' });
    expect(likeButton).toHaveClass('c-character-action-button', 'c-character-action-button--standard');
    expect(likeButton.textContent).toBe('');
    expect(likeButton.querySelector('.lucide-heart')).toBeInTheDocument();
    expect(likeButton.querySelector('.lucide-heart-plus')).not.toBeInTheDocument();
    const statsTrigger = screen.getByRole('button', { name: /查看 林若悠 的热度统计/ });
    expect(statsTrigger).not.toHaveClass('c-icon-button');
    expect(statsTrigger).toHaveClass('c-character-detail__stats-trigger');
    expect(statsTrigger).not.toHaveTextContent('热度统计');
    expect(screen.getByRole('button', { name: '分享' })).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: '详情版本' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '乔梦玉' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: '乔梦玉' })).toHaveAttribute(
      'href',
      '/v51/characters/%E4%B9%94%E6%A2%A6%E7%8E%89',
    );
  });
});
