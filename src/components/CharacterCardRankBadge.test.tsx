import { render, screen } from '@testing-library/react';
import { CharacterCardRankBadge } from './CharacterCardRankBadge';

describe('CharacterCardRankBadge', () => {
  it('presents a resolved weekly rank as an independent, labelled card surface', () => {
    render(
      <CharacterCardRankBadge
        visual={{ state: 'ranked', rank: 1, tier: 'rank-1' }}
      />,
    );

    const badge = screen.getByRole('img', { name: '第 1 名' });
    expect(badge).toHaveClass('c-character-card__rank-badge');
    expect(badge).toHaveAttribute('data-state', 'ranked');
    expect(badge.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-tier', 'rank-1');
  });
});
