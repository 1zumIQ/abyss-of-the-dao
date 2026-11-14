import { describe, expect, it } from 'vitest';
import { APPLAUSE_FEATURED_TOP_LIMIT } from '@daoyuan/applause/domain';
import type { RealmTier } from '@daoyuan/content/character/domain/contracts';
import type { BuiltinGalleryCharacter } from '@/features/gallery/gallery';
import {
  orderGalleryCharacters,
  type GalleryOrderingOptions,
  type WeeklyRanking,
} from "./gallery-ordering";

function character(
  id: number,
  name: string,
  realmTier: RealmTier = '金丹期',
  overrides: Partial<BuiltinGalleryCharacter> = {},
): BuiltinGalleryCharacter {
  return {
    id,
    entryId: `wiki:${id}`,
    name,
    aliases: [],
    affiliation: '散修',
    gender: '女',
    world: '玄天界',
    realm: realmTier,
    realmTier,
    cardSummary: '',
    ...overrides,
  };
}

const candidates = [
  character(1, '白芷', '金丹期'),
  character(2, '安宁', '炼气期'),
  character(3, '陈月', '元婴期'),
  character(4, '丁兰', '筑基期'),
  character(5, '林雪', '合体期'),
  character(6, '方晴', '化神期'),
];

const completeCounts = new Map(candidates.map((item, index) => [item.id, index]));
function options(overrides: Partial<GalleryOrderingOptions> = {}): GalleryOrderingOptions {
  return {
    mode: 'discovery',
    searchActive: false,
    shuffleSeed: 0x1234_5678,
    weeklyRanking: { state: 'ready', counts: completeCounts },
    featuredTop: { state: 'ready', source: 'previous', characterIds: [] },
    featuredColumnCount: 3,
    featureEnabled: true,
    ...overrides,
  };
}

function ids(result: ReturnType<typeof orderGalleryCharacters>): number[] {
  return result.characters.map((item) => item.id);
}

describe('gallery discovery ordering', () => {
  it('is stable for a seed and independent of source order', () => {
    const first = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const second = orderGalleryCharacters([...candidates].reverse(), options({ featureEnabled: false }));
    expect(ids(first)).toEqual(ids(second));
  });

  it('produces a different deterministic order for a different seed', () => {
    const first = orderGalleryCharacters(candidates, options({ featureEnabled: false, shuffleSeed: 1 }));
    const second = orderGalleryCharacters(candidates, options({ featureEnabled: false, shuffleSeed: 2 }));
    expect(ids(first)).not.toEqual(ids(second));
  });

  it('preserves relative random order when filtering to a subset', () => {
    const full = ids(orderGalleryCharacters(candidates, options({ featureEnabled: false })));
    const subsetCandidates = candidates.filter((item) => item.id !== 2 && item.id !== 5);
    const subset = ids(orderGalleryCharacters(subsetCandidates, options({ featureEnabled: false })));
    expect(subset).toEqual(full.filter((id) => id !== 2 && id !== 5));
  });

  it('pins the SSR previous-week top row without duplicating characters', () => {
    const counts = new Map([[1, 20], [2, 50], [3, 10], [4, 40], [5, 30], [6, 0]]);
    const randomOrder = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking: { state: 'ready', counts },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [2, 4, 5],
      },
      featuredColumnCount: 3,
    }));

    expect(ids(result).slice(0, 3)).toEqual([2, 4, 5]);
    expect(ids(result).slice(3)).toEqual(ids(randomOrder).filter((id) => !new Set([2, 4, 5]).has(id)));
    expect(new Set(ids(result)).size).toBe(candidates.length);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(result.appliedMode).toBe('random');
  });

  it('fills a featured row from SSR character ids regardless of weekly counts', () => {
    const zeroCounts = new Map(candidates.map((item) => [item.id, 0]));
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking: { state: 'ready', counts: zeroCounts },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [5, 4, 3, 2, 1],
      },
      featuredColumnCount: 5,
    }));

    expect(result.characters.slice(0, 5).map((item) => item.name)).toEqual([
      '林雪',
      '丁兰',
      '陈月',
      '安宁',
      '白芷',
    ]);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 5, source: 'previous' });
  });

  it('caps the SSR featured row at ten characters', () => {
    const manyCandidates = Array.from({ length: 12 }, (_, index) => (
      character(index + 21, `角色${index + 1}`, '金丹期')
    ));
    const counts = new Map(manyCandidates.map((item, index) => [item.id, 100 - index]));
    const result = orderGalleryCharacters(manyCandidates, options({
      weeklyRanking: { state: 'ready', counts },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: manyCandidates.map(({ id }) => id),
      },
      featuredColumnCount: 12,
    }));

    expect(result.featuredRow).toEqual({
      state: 'ready', count: APPLAUSE_FEATURED_TOP_LIMIT, source: 'previous',
    });
    expect(ids(result).slice(0, APPLAUSE_FEATURED_TOP_LIMIT))
      .toEqual(manyCandidates.slice(0, APPLAUSE_FEATURED_TOP_LIMIT).map(({ id }) => id));
    expect(new Set(ids(result)).size).toBe(manyCandidates.length);
  });
});

describe('gallery legacy ordering', () => {
  it('preserves provider ranking while a search is active', () => {
    const legacyCandidates = [
      character(1, '宗门乙', '金丹期'),
      character(2, '宗门甲', '元婴期'),
      character(3, '同级乙', '筑基期', { aliases: ['宗门弟子'] }),
      character(4, '同级甲', '筑基期', { aliases: ['宗门长老'] }),
      character(5, '正文人物', '凡人'),
      character(6, '低境界', '炼气期', { affiliation: '宗门' }),
    ];
    const result = orderGalleryCharacters(legacyCandidates, options({
      mode: 'legacy',
      searchActive: true,
      weeklyRanking: { state: 'failed' },
      featureEnabled: false,
    }));

    expect(result.characters).toEqual(legacyCandidates);
    expect(result.appliedMode).toBe('legacy');
    expect(result.featuredRow).toBeUndefined();
  });

  it('pins the shared weekly top row before the legacy tail', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'legacy',
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [5, 3, 1],
      },
    }));

    expect(ids(result)).toEqual([5, 3, 1, 2, 4, 6]);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(result.appliedMode).toBe('legacy');
  });

  it('renders the SSR top row with the legacy tail while the weekly snapshot is loading', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'legacy',
      weeklyRanking: { state: 'loading' },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [5, 3, 1],
      },
    }));

    expect(ids(result)).toEqual([5, 3, 1, 2, 4, 6]);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(result.appliedMode).toBe('legacy');
  });

  it('removes featured semantics in filtered views without changing legacy order', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'legacy',
      weeklyRanking: { state: 'loading' },
      featureEnabled: false,
    }));

    expect(ids(result)).toEqual([2, 4, 1, 3, 6, 5]);
    expect(result.featuredRow).toBeUndefined();
    expect(result.appliedMode).toBe('legacy');
  });
});

describe('gallery search ordering', () => {
  it.each(['discovery', 'ranked'] as const)(
    'uses legacy relevance ordering instead of %s ordering while searching',
    (mode) => {
      const searchCandidates = [
        character(1, '宗门乙', '金丹期'),
        character(2, '宗门甲', '元婴期'),
        character(3, '同级乙', '筑基期', { aliases: ['宗门弟子'] }),
        character(4, '同级甲', '筑基期', { aliases: ['宗门长老'] }),
        character(5, '正文人物', '凡人'),
        character(6, '低境界', '炼气期', { affiliation: '宗门' }),
      ];
      const result = orderGalleryCharacters(searchCandidates, options({
        mode,
        searchActive: true,
        weeklyRanking: {
          state: 'ready',
          counts: new Map([[1, 10], [2, 20], [3, 30], [4, 30], [5, 10_000], [6, 30]]),
        },
        featureEnabled: false,
      }));

      expect(result.characters).toEqual(searchCandidates);
      expect(result.appliedMode).toBe('legacy');
      expect(result.featuredRow).toBeUndefined();
    },
  );
});

describe('gallery ranked ordering', () => {
  it('keeps the SSR featured row when ranking an unfiltered gallery', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [6, 5, 4],
      },
    }));
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(result.appliedMode).toBe('ranked');
  });

  it('pins the previous-week Top N before the remaining current-week ranked order', () => {
    const counts = new Map([[1, 100], [2, 80], [3, 60], [4, 40], [5, 20], [6, 0]]);
    const result = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      weeklyRanking: { state: 'ready', counts },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [5, 3, 1],
      },
    }));

    expect(ids(result)).toEqual([5, 3, 1, 2, 4, 6]);
    expect(new Set(ids(result)).size).toBe(candidates.length);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(result.appliedMode).toBe('ranked');
  });

  it('keeps current-week ranking but hides the first row when historical Top N is unavailable', () => {
    const counts = new Map([[1, 20], [2, 50], [3, 10], [4, 40], [5, 30], [6, 0]]);
    const ranked = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      weeklyRanking: { state: 'ready', counts },
      featuredTop: { state: 'unavailable' },
    }));
    const rankedBaseline = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      weeklyRanking: { state: 'ready', counts },
      featureEnabled: false,
    }));
    const discovery = orderGalleryCharacters(candidates, options({
      weeklyRanking: { state: 'ready', counts },
      featuredTop: { state: 'unavailable' },
    }));
    const discoveryBaseline = orderGalleryCharacters(candidates, options({ featureEnabled: false }));

    expect(ids(ranked)).toEqual(ids(rankedBaseline));
    expect(ranked.featuredRow).toBeUndefined();
    expect(ranked.appliedMode).toBe('ranked');
    expect(ids(discovery)).toEqual(ids(discoveryBaseline));
    expect(discovery.featuredRow).toBeUndefined();
    expect(discovery.appliedMode).toBe('random');
  });
});

describe('weekly ranking readiness', () => {
  it.each<[{ state: 'idle' | 'loading' }, string]>([
    [{ state: 'idle' }, 'idle'],
    [{ state: 'loading' }, 'loading'],
  ])('renders the SSR top row while the weekly snapshot is %s', (weeklyRanking) => {
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking,
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [2, 4, 5],
      },
    }));
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(ids(result).slice(0, 3)).toEqual([2, 4, 5]);
    expect(new Set(ids(result)).size).toBe(candidates.length);
    expect(result.appliedMode).toBe('random');
  });

  it.each<[WeeklyRanking, string]>([
    [{ state: 'failed' }, 'failed'],
    [{ state: 'ready' }, 'missing'],
    [{ state: 'ready', counts: new Map([[1, 10]]) }, 'incomplete'],
    [{ state: 'ready', counts: new Map(candidates.map((item) => [item.id, -1])) }, 'invalid'],
  ])('keeps the fallback tail for a %s weekly snapshot', (weeklyRanking) => {
    const baseline = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({ weeklyRanking }));
    expect(ids(result)).toEqual(ids(baseline));
    expect(result.featuredRow).toBeUndefined();
    expect(result.appliedMode).toBe('random');
  });

  it.each<[WeeklyRanking, string]>([
    [{ state: 'failed' }, 'failed'],
    [{ state: 'ready' }, 'missing'],
    [{ state: 'ready', counts: new Map([[1, 10]]) }, 'incomplete'],
    [{ state: 'ready', counts: new Map(candidates.map((item) => [item.id, -1])) }, 'invalid'],
  ])('still renders the SSR top row for a %s weekly snapshot', (weeklyRanking) => {
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking,
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [2, 4, 5],
      },
    }));
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(ids(result).slice(0, 3)).toEqual([2, 4, 5]);
    expect(new Set(ids(result)).size).toBe(candidates.length);
    expect(result.appliedMode).toBe('random');
  });

  it('keeps the featured-row skeleton only while the column count is unknown', () => {
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking: { state: 'loading' },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [2, 4, 5],
      },
      featuredColumnCount: undefined,
    }));
    expect(result.featuredRow).toEqual({ state: 'loading' });
    expect(result.appliedMode).toBe('random');
  });

  it('keeps discovery random and shows loading until the column count is known', () => {
    const baseline = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({ featuredColumnCount: undefined }));
    expect(ids(result)).toEqual(ids(baseline));
    expect(result.featuredRow).toEqual({ state: 'loading' });
  });

  it('applies complete ranked ordering before columns are known but keeps the row skeleton', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      featuredColumnCount: undefined,
    }));
    expect(ids(result)).toEqual([6, 5, 4, 3, 2, 1]);
    expect(result.featuredRow).toEqual({ state: 'loading' });
    expect(result.appliedMode).toBe('ranked');
  });

  it('does not partially rank while a ranked request is loading', () => {
    const baseline = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      weeklyRanking: { state: 'loading' },
    }));
    expect(ids(result)).toEqual(ids(baseline));
    expect(result.featuredRow).toBeUndefined();
    expect(result.appliedMode).toBe('random');
  });

  it('renders the SSR top row with a random tail while a ranked request is loading', () => {
    const result = orderGalleryCharacters(candidates, options({
      mode: 'ranked',
      weeklyRanking: { state: 'loading' },
      featuredTop: {
        state: 'ready',
        source: 'previous',
        characterIds: [6, 5, 4],
      },
    }));
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3, source: 'previous' });
    expect(ids(result).slice(0, 3)).toEqual([6, 5, 4]);
    expect(result.appliedMode).toBe('random');
  });

  it('disables featured behavior for filtered candidates', () => {
    const filteredCandidates = candidates.slice(0, 3);
    const discovery = orderGalleryCharacters(filteredCandidates, options({
      featureEnabled: false,
      weeklyRanking: { state: 'loading' },
    }));
    const ranked = orderGalleryCharacters(filteredCandidates, options({
      mode: 'ranked',
      featureEnabled: false,
      weeklyRanking: { state: 'ready', counts: new Map([[1, 1], [2, 3], [3, 2]]) },
    }));

    expect(discovery.featuredRow).toBeUndefined();
    expect(discovery.appliedMode).toBe('random');
    expect(ids(ranked)).toEqual([2, 3, 1]);
    expect(ranked.featuredRow).toBeUndefined();
    expect(ranked.appliedMode).toBe('ranked');
  });
});
