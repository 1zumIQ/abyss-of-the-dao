import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import type { BuiltinGalleryCharacter, GalleryOrderMode } from './gallery';
import { useGalleryOrdering, useRetainedWeeklyRanking } from "./use-gallery-ordering";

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

describe('gallery ordering', () => {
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

  const candidates = [1, 2, 3].map((id): BuiltinGalleryCharacter => ({
    id, entryId: `wiki:${id}`, name: `c${id}`, aliases: [], affiliation: '散修', gender: '女',
    world: '玄天界', realm: '金丹期', realmTier: '金丹期', cardSummary: '',
  }));
  const rising = readySnapshot(1, new Map([[1, 1], [2, 2], [3, 3]]));
  const falling = readySnapshot(2, new Map([[1, 3], [2, 2], [3, 1]]));
  const renderOrdering = (mode: GalleryOrderMode) => renderHook(
    (props: { mode: GalleryOrderMode; weeklyRanking: ApplauseWeeklyRankingSnapshot }) => useGalleryOrdering({
      candidates, searchActive: false, featureEnabled: false, freezeWeeklyRanking: false, ...props,
    }),
    { initialProps: { mode, weeklyRanking: rising } },
  );

  it.each(['discovery', 'legacy'] as const)('keeps the %s list when a new weekly ranking arrives', (mode) => {
    const { result, rerender } = renderOrdering(mode);
    const { characters } = result.current;

    rerender({ mode, weeklyRanking: falling });

    expect(result.current.characters).toBe(characters);
  });

  it('orders by the current ranking as soon as the reader ranks, and again when it changes', () => {
    const { result, rerender } = renderOrdering('discovery');
    const ids = () => result.current.characters.map((character) => 'id' in character && character.id);
    rerender({ mode: 'discovery', weeklyRanking: falling });

    rerender({ mode: 'ranked', weeklyRanking: falling });
    expect(ids()).toEqual([1, 2, 3]);

    rerender({ mode: 'ranked', weeklyRanking: rising });
    expect(ids()).toEqual([3, 2, 1]);
  });
});
