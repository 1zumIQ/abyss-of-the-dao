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

  it('serves the 2x glyph set and a shadow level for hero placements', () => {
    const { container } = render(
      <ApplauseRankBadge
        visual={{ state: 'ranked', tier: 'rank-1', rank: 1 }}
        resolution="2x"
        shadow="lg"
      />,
    );

    expect(container.querySelector('img')).toHaveAttribute(
      'src',
      '/rank-logos/runtime/2x/rank-1.webp',
    );
    expect(container.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-shadow', 'lg');
  });

  it.each([
    ['rank-1', 1, '/rank-logos/runtime/rank-1.webp'],
    ['rank-7', 7, '/rank-logos/runtime/rank-7.webp'],
    ['rank-10', 8, '/rank-logos/runtime/rank-10.webp'],
    ['rank-100', 42, '/rank-logos/runtime/rank-100.webp'],
    ['rank-100-plus', 101, '/rank-logos/runtime/rank-100-plus.webp'],
  ] as const)('renders the %s runtime asset', (tier, rank, src) => {
    const { container } = render(
      <ApplauseRankBadge visual={{ state: 'ranked', tier, rank }} />,
    );

    const badge = container.querySelector('.c-applause-rank-badge');
    expect(badge).toHaveAttribute('aria-hidden', 'true');
    expect(badge).toHaveAttribute('data-tier', tier);
    expect(container.querySelector('img')).toHaveAttribute('src', src);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it.each([
    ['unranked', ''],
    ['loading', ''],
    ['failed', '?'],
  ] as const)('renders the %s neutral state without a misleading image', (state, text) => {
    const { container } = render(
      <ApplauseRankBadge visual={{ state }} />,
    );

    expect(container.querySelector('.c-applause-rank-badge')).toHaveAttribute('data-state', state);
    expect(container.querySelector('img')).not.toBeInTheDocument();
    expect(container.querySelector('.c-applause-rank-badge__neutral')).toHaveTextContent(text);
  });

  it.each([
    [{ state: 'ranked', tier: 'rank-1', rank: 1 }, '第 1 名'],
    [{ state: 'ranked', tier: 'rank-10', rank: 9 }, '前十'],
    [{ state: 'ranked', tier: 'rank-100', rank: 36 }, '前百'],
    [{ state: 'ranked', tier: 'rank-100-plus', rank: 128 }, '百名以后'],
    [{ state: 'unranked' }, '未上榜'],
    [{ state: 'loading' }, '排名加载中'],
    [{ state: 'failed' }, '排名暂不可用'],
  ] satisfies Array<[ApplauseRankBadgeVisual, string]>)('describes %j as %s', (visual, label) => {
    expect(applauseRankBadgeLabel(visual)).toBe(label);
  });
});
