import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ApplauseWeeklyRankingSnapshot } from '@/modules/catalog/applause/client';
import { useRetainedWeeklyRanking } from './use-gallery-ordering';

function readySnapshot(
  authorityAtMs: number,
  counts: ReadonlyMap<number, number>,
): ApplauseWeeklyRankingSnapshot {
  return {
    state: 'ready',
    refreshing: false,
    weekId: '2026-W28',
    counts,
    authorityAtMs,
  };
}

describe('gallery weekly ordering freeze', () => {
  it('retains the opening snapshot while a modal is active and releases the latest on close', () => {
    const initial = readySnapshot(1, new Map([[1, 10], [2, 5]]));
    const beforeOpen = readySnapshot(1.5, new Map([[1, 9], [2, 6]]));
    const latest = readySnapshot(2, new Map([[1, 5], [2, 10]]));
    const { result, rerender } = renderHook(
      ({ snapshot, frozen }) => useRetainedWeeklyRanking(snapshot, frozen),
      { initialProps: { snapshot: initial, frozen: false } },
    );

    expect(result.current).toBe(initial);
    rerender({ snapshot: beforeOpen, frozen: false });
    expect(result.current).toBe(beforeOpen);
    rerender({ snapshot: latest, frozen: true });
    expect(result.current).toBe(beforeOpen);
    rerender({ snapshot: latest, frozen: false });
    expect(result.current).toBe(latest);
  });
});
