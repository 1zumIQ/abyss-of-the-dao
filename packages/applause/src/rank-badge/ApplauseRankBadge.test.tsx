import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  ApplauseRankBadge,
  applauseRankBadgeLabel,
  resolveApplauseRankBadgeVisual,
  type ApplauseRankBadgeVisual,
} from './ApplauseRankBadge';

describe('ApplauseRankBadge', () => {
  it('resolves ranked, unranked, loading, and failed badge visuals', () => {
    expect(resolveApplauseRankBadgeVisual({
      count: 12,
      rank: 2,
      badgeTier: 'rank-2',
    }, 'ready')).toEqual({ state: 'ranked', rank: 2, tier: 'rank-2' });
    expect(resolveApplauseRankBadgeVisual({
      count: 0,
    }, 'ready')).toEqual({ state: 'unranked' });
    expect(resolveApplauseRankBadgeVisual(undefined, 'loading')).toEqual({ state: 'loading' });
    expect(resolveApplauseRankBadgeVisual(undefined, 'failed')).toEqual({ state: 'failed' });
  });

  it('lets the browser take the glyph set that suits its slot and screen', () => {
    render(
      <ApplauseRankBadge
        visual={{ state: 'ranked', tier: 'rank-1', rank: 1 }}
        size="3.5rem"
      />,
    );

    const image = screen.getByAltText('');
    expect(image).toHaveAttribute('sizes', '3.5rem');
    expect(image).toHaveAttribute(
      'srcset',
      '/rank-logos/runtime/rank-1.webp 64w, /rank-logos/runtime/2x/rank-1.webp 128w, /rank-logos/runtime/4x/rank-1.webp 256w',
    );
  });

  it.each([
    ['rank-1', 1, '/rank-logos/runtime/rank-1.webp'],
    ['rank-7', 7, '/rank-logos/runtime/rank-7.webp'],
    ['rank-10', 8, '/rank-logos/runtime/rank-10.webp'],
    ['rank-100', 42, '/rank-logos/runtime/rank-100.webp'],
    ['rank-100-plus', 101, '/rank-logos/runtime/rank-100-plus.webp'],
  ] as const)('renders the %s runtime asset', (tier, rank, src) => {
    render(
      <ApplauseRankBadge visual={{ state: 'ranked', tier, rank }} />,
    );

    expect(screen.getByAltText('')).toHaveAttribute('src', src);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it.each(['unranked', 'loading', 'failed'] as const)(
    'renders the %s state without a misleading ranked image', (state) => {
      render(
        <ApplauseRankBadge visual={{ state }} />,
      );

      expect(screen.queryByAltText('')).not.toBeInTheDocument();
    },
  );

  it.each([
    [{ state: 'ranked', tier: 'rank-1', rank: 1 }, "Rank 1"],
    [{ state: 'ranked', tier: 'rank-10', rank: 9 }, "Top 10"],
    [{ state: 'ranked', tier: 'rank-100', rank: 36 }, "Top 100"],
    [{ state: 'ranked', tier: 'rank-100-plus', rank: 128 }, "Beyond top 100"],
    [{ state: 'unranked' }, "Unranked"],
    [{ state: 'loading' }, "Loading rank"],
    [{ state: 'failed' }, "Rank unavailable"],
  ] satisfies Array<[ApplauseRankBadgeVisual, string]>)('describes %j as %s', (visual, label) => {
    expect(applauseRankBadgeLabel(visual)).toBe(label);
  });
});
