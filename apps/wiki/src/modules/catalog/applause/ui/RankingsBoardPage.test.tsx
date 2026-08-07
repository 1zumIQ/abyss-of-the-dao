import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import {
  RankingsBoardList,
  RankingsBoardTabs,
  RankingsBoardUnavailable,
} from './RankingsBoardPage';

describe('RankingsBoardPage', () => {
  it('renders only characters with positive counts in ranked order', () => {
    render(
      <RankingsBoardList
        title="2026-W31 周点赞排行"
        entries={[
          { characterId: 3, name: '丙', count: 0 },
          { characterId: 1, name: '甲', count: 9 },
          { characterId: 2, name: '乙', count: 5 },
        ]}
      />,
    );

    const rows = screen.getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(rows[0].textContent).toContain('甲');
    expect(rows[1].textContent).toContain('乙');
    expect(screen.queryByText('丙')).toBeNull();
    expect(screen.queryByText('该周期暂无数据')).toBeNull();
  });

  it('shows the empty state when no character has a positive count', () => {
    render(
      <RankingsBoardList
        title="2026-W31 周点赞排行"
        entries={[{ characterId: 1, name: '甲', count: 0 }]}
      />,
    );

    expect(screen.getByText('该周期暂无数据')).toBeInTheDocument();
  });

  it('marks the active tab and links the remaining views', () => {
    render(<RankingsBoardTabs active="weekly" />);

    expect(screen.getByRole('link', { name: '总览' })).toHaveAttribute(
      'href',
      '/applause/rankings',
    );
    expect(screen.getByRole('link', { name: '周榜' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: '月榜' })).toHaveAttribute(
      'href',
      '/applause/rankings#monthly',
    );
  });

  it('renders the unavailable skeleton', () => {
    render(<RankingsBoardUnavailable title="2026-W31 周点赞排行" />);

    expect(screen.getByText('数据暂不可用，请稍后再试')).toBeInTheDocument();
  });
});
