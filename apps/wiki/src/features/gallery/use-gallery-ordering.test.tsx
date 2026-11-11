import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import type { GalleryCharacter } from '@/features/gallery/gallery';
import {
  useGalleryOrdering,
  useRetainedWeeklyRanking,
} from "./use-gallery-ordering";

const CANDIDATES: GalleryCharacter[] = [
  {
    id: 1,
    entryId: 'wiki:1',
    name: '测试角色甲',
    aliases: [],
    affiliation: '散修',
    affiliations: ['散修'],
    gender: '女',
    world: '玄天界',
    realm: '筑基初期',
    realmTier: '筑基期',
    cardSummary: '测试身份',
  },
  {
    id: 2,
    entryId: 'wiki:2',
    name: '测试角色乙',
    aliases: [],
    affiliation: '玉灵宫',
    affiliations: ['玉灵宫'],
    gender: '男',
    world: '玄天界',
    realm: '金丹初期',
    realmTier: '金丹期',
    cardSummary: '测试身份',
  },
];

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
  it('keeps candidates visible before the document shuffle seed hydrates', () => {
    function ServerOrderingProbe() {
      const ordering = useGalleryOrdering({
        candidates: CANDIDATES,
        searchActive: false,
        mode: 'discovery',
        weeklyRanking: { state: 'idle', refreshing: false },
        featureEnabled: true,
        freezeWeeklyRanking: false,
      });

      return <span>{ordering.characters.length}</span>;
    }

    expect(renderToString(<ServerOrderingProbe />)).toContain('>2<');
  });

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
