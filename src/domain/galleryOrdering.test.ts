import { describe, expect, it } from '@jest/globals';
import type { CharacterRecord, RealmTier } from './character';
import {
  orderGalleryCharacters,
  type GalleryOrderingOptions,
  type WeeklyRanking,
} from './galleryOrdering';

function character(
  id: number,
  name: string,
  realmTier: RealmTier = '金丹期',
  overrides: Partial<CharacterRecord> = {},
): CharacterRecord {
  return {
    id,
    name,
    aliases: [],
    enabled: true,
    sourceComment: '',
    affiliation: '散修',
    gender: '女',
    world: '玄天界',
    realm: realmTier,
    realmTier,
    rawText: name,
    image: '',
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
    query: '',
    shuffleSeed: 0x1234_5678,
    weeklyRanking: { state: 'ready', counts: completeCounts },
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

  it('extracts a complete weekly top row without duplicating characters', () => {
    const counts = new Map([[1, 20], [2, 50], [3, 10], [4, 40], [5, 30], [6, 0]]);
    const randomOrder = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({
      weeklyRanking: { state: 'ready', counts },
      featuredColumnCount: 3,
    }));

    expect(ids(result).slice(0, 3)).toEqual([2, 4, 5]);
    expect(ids(result).slice(3)).toEqual(ids(randomOrder).filter((id) => !new Set([2, 4, 5]).has(id)));
    expect(new Set(ids(result)).size).toBe(candidates.length);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3 });
    expect(result.appliedMode).toBe('random');
  });

  it('fills a featured row with zero-count characters using realm then Chinese name', () => {
    const tiedCandidates = [
      character(11, '赵月', '元婴期'),
      character(12, '林雪', '金丹期'),
      character(13, '安宁', '金丹期'),
      character(14, '王晴', '炼气期'),
      character(15, '周宁', '未知'),
    ];
    const zeroCounts = new Map(tiedCandidates.map((item) => [item.id, 0]));
    const result = orderGalleryCharacters(tiedCandidates, options({
      weeklyRanking: { state: 'ready', counts: zeroCounts },
      featuredColumnCount: 5,
    }));

    expect(result.characters.slice(0, 5).map((item) => item.name)).toEqual([
      '王晴',
      '安宁',
      '林雪',
      '赵月',
      '周宁',
    ]);
    expect(result.featuredRow).toEqual({ state: 'ready', count: 5 });
  });
});

describe('gallery ranked ordering', () => {
  it('orders by relevance, weekly count, realm, Chinese name, then id', () => {
    const rankedCandidates = [
      character(1, '宗门乙', '金丹期'),
      character(2, '宗门甲', '元婴期'),
      character(3, '同级乙', '筑基期', { aliases: ['宗门弟子'] }),
      character(4, '同级甲', '筑基期', { aliases: ['宗门长老'] }),
      character(5, '正文人物', '凡人', { rawText: '曾加入宗门' }),
      character(6, '低境界', '炼气期', { affiliation: '宗门' }),
    ];
    const counts = new Map([[1, 10], [2, 20], [3, 30], [4, 30], [5, 10_000], [6, 30]]);
    const result = orderGalleryCharacters(rankedCandidates, options({
      mode: 'ranked',
      query: '宗门',
      weeklyRanking: { state: 'ready', counts },
      featureEnabled: false,
    }));

    expect(result.characters.map((item) => item.name)).toEqual([
      '宗门甲',
      '宗门乙',
      '低境界',
      '同级甲',
      '同级乙',
      '正文人物',
    ]);
    expect(result.appliedMode).toBe('ranked');
    expect(result.featuredRow).toBeUndefined();
  });

  it('keeps the featured-row marker when ranking an unfiltered gallery', () => {
    const result = orderGalleryCharacters(candidates, options({ mode: 'ranked' }));
    expect(result.featuredRow).toEqual({ state: 'ready', count: 3 });
    expect(result.appliedMode).toBe('ranked');
  });
});

describe('weekly ranking readiness', () => {
  it.each<[{ state: 'idle' | 'loading' }, string]>([
    [{ state: 'idle' }, 'idle'],
    [{ state: 'loading' }, 'loading'],
  ])('shows a featured-row skeleton for a %s snapshot', (weeklyRanking) => {
    const result = orderGalleryCharacters(candidates, options({ weeklyRanking }));
    expect(result.featuredRow).toEqual({ state: 'loading' });
    expect(result.appliedMode).toBe('random');
  });

  it.each<[WeeklyRanking, string]>([
    [{ state: 'failed' }, 'failed'],
    [{ state: 'ready' }, 'missing'],
    [{ state: 'ready', counts: new Map([[1, 10]]) }, 'incomplete'],
    [{ state: 'ready', counts: new Map(candidates.map((item) => [item.id, -1])) }, 'invalid'],
  ])('falls back atomically for a %s weekly snapshot', (weeklyRanking) => {
    const baseline = orderGalleryCharacters(candidates, options({ featureEnabled: false }));
    const result = orderGalleryCharacters(candidates, options({ weeklyRanking }));
    expect(ids(result)).toEqual(ids(baseline));
    expect(result.featuredRow).toBeUndefined();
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
    expect(result.featuredRow).toEqual({ state: 'loading' });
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
