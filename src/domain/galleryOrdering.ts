import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTopSource,
} from '../applause/contracts';
import { realmSortWeight, type CharacterRecord } from '@/modules/catalog/character/domain';
import { characterSearchRelevance } from './characterSearch';

export type GalleryOrderMode = 'discovery' | 'ranked';

export interface WeeklyRanking {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  counts?: ReadonlyMap<number, number>;
}

export type WeeklySortableCharacter = Pick<CharacterRecord, 'id' | 'name' | 'realmTier'>;

export type GalleryFeaturedTop =
  | {
    state: 'ready';
    source: ApplauseFeaturedTopSource;
    characterIds: readonly number[];
  }
  | {
    state: 'unavailable';
  };

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number; source: ApplauseFeaturedTopSource };

export interface GalleryOrderingOptions {
  mode: GalleryOrderMode;
  query: string;
  shuffleSeed: number;
  weeklyRanking: WeeklyRanking;
  featuredTop?: GalleryFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
}

export interface GalleryOrderingResult {
  characters: CharacterRecord[];
  featuredRow?: GalleryFeaturedRow;
  appliedMode: 'random' | 'ranked';
}

function mixUint32(value: number): number {
  let mixed = value >>> 0;
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  mixed = Math.imul(mixed ^ (mixed >>> 16), 0x45d9f3b);
  return (mixed ^ (mixed >>> 16)) >>> 0;
}

function seededCharacterScore(seed: number, characterId: number): number {
  const lowBits = characterId >>> 0;
  const highBits = Math.floor(characterId / 0x1_0000_0000) >>> 0;
  return mixUint32((seed >>> 0) ^ mixUint32(lowBits) ^ Math.imul(highBits, 0x9e3779b1));
}

function stableRandomOrder(characters: readonly CharacterRecord[], seed: number): CharacterRecord[] {
  const scores = new Map<number, number>();
  for (const character of characters) {
    scores.set(character.id, seededCharacterScore(seed, character.id));
  }

  return [...characters].sort((a, b) => {
    const scoreDelta = scores.get(a.id)! - scores.get(b.id)!;
    if (scoreDelta !== 0) return scoreDelta;
    return a.id - b.id;
  });
}

function completeWeeklyCounts(
  characters: readonly CharacterRecord[],
  weeklyRanking: WeeklyRanking,
): ReadonlyMap<number, number> | undefined {
  const { counts } = weeklyRanking;
  if (weeklyRanking.state !== 'ready' || !counts) return undefined;

  return characters.every((character) => {
    const count = counts.get(character.id);
    return Number.isSafeInteger(count) && (count ?? -1) >= 0;
  })
    ? counts
    : undefined;
}

export function compareWeeklyCharacters(
  a: WeeklySortableCharacter,
  b: WeeklySortableCharacter,
  weeklyCounts: ReadonlyMap<number, number>,
): number {
  const countA = weeklyCounts.get(a.id)!;
  const countB = weeklyCounts.get(b.id)!;
  if (countA !== countB) return countA < countB ? 1 : -1;

  const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
  if (realmDelta !== 0) return realmDelta;

  const nameDelta = a.name.localeCompare(b.name, 'zh-CN');
  if (nameDelta !== 0) return nameDelta;
  return a.id - b.id;
}

export function selectTopWeeklyCharacters<T extends WeeklySortableCharacter>(
  characters: readonly T[],
  weeklyCounts: ReadonlyMap<number, number>,
  limit: number,
): T[] {
  if (!Number.isSafeInteger(limit) || limit <= 0) return [];
  return [...characters]
    .sort((a, b) => compareWeeklyCharacters(a, b, weeklyCounts))
    .slice(0, limit);
}

function rankedOrder(
  characters: readonly CharacterRecord[],
  query: string,
  weeklyCounts: ReadonlyMap<number, number>,
): CharacterRecord[] {
  const relevance = new Map<CharacterRecord, number>();
  for (const character of characters) {
    relevance.set(character, characterSearchRelevance(character, query));
  }

  return [...characters].sort((a, b) => {
    const relevanceDelta = relevance.get(a)! - relevance.get(b)!;
    if (relevanceDelta !== 0) return relevanceDelta;
    return compareWeeklyCharacters(a, b, weeklyCounts);
  });
}

function isKnownColumnCount(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0;
}

function resolveFeaturedCharacters(
  candidates: readonly CharacterRecord[],
  weeklyCounts: ReadonlyMap<number, number>,
  featuredTop: GalleryFeaturedTop | undefined,
  count: number,
): CharacterRecord[] {
  if (featuredTop?.state !== 'ready') return [];

  if (featuredTop.source === 'current') {
    return selectTopWeeklyCharacters(candidates, weeklyCounts, count);
  }

  const candidatesById = new Map(candidates.map((character) => [character.id, character]));
  const featuredCharacters: CharacterRecord[] = [];
  const seenIds = new Set<number>();
  for (const characterId of featuredTop.characterIds) {
    if (featuredCharacters.length >= count || seenIds.has(characterId)) continue;
    const character = candidatesById.get(characterId);
    if (!character) continue;
    seenIds.add(characterId);
    featuredCharacters.push(character);
  }
  return featuredCharacters;
}

export function orderGalleryCharacters(
  candidates: readonly CharacterRecord[],
  options: GalleryOrderingOptions,
): GalleryOrderingResult {
  const randomCharacters = stableRandomOrder(candidates, options.shuffleSeed);

  if (!options.featureEnabled && options.mode === 'discovery') {
    return { characters: randomCharacters, appliedMode: 'random' };
  }

  if (options.weeklyRanking.state === 'idle' || options.weeklyRanking.state === 'loading') {
    return {
      characters: randomCharacters,
      ...(options.featureEnabled ? { featuredRow: { state: 'loading' as const } } : {}),
      appliedMode: 'random',
    };
  }

  const weeklyCounts = completeWeeklyCounts(candidates, options.weeklyRanking);
  if (!weeklyCounts) {
    return { characters: randomCharacters, appliedMode: 'random' };
  }

  if (!options.featureEnabled) {
    if (options.mode === 'ranked') {
      return {
        characters: rankedOrder(candidates, options.query, weeklyCounts),
        appliedMode: 'ranked',
      };
    }
    return { characters: randomCharacters, appliedMode: 'random' };
  }

  const orderedCharacters = options.mode === 'ranked'
    ? rankedOrder(candidates, options.query, weeklyCounts)
    : randomCharacters;
  if (options.featuredTop?.state !== 'ready') {
    return {
      characters: orderedCharacters,
      appliedMode: options.mode === 'ranked' ? 'ranked' : 'random',
    };
  }

  if (!isKnownColumnCount(options.featuredColumnCount)) {
    return {
      characters: orderedCharacters,
      featuredRow: { state: 'loading' },
      appliedMode: options.mode === 'ranked' ? 'ranked' : 'random',
    };
  }

  const featuredCount = Math.min(
    options.featuredColumnCount,
    APPLAUSE_FEATURED_TOP_LIMIT,
    candidates.length,
  );
  const featuredCharacters = resolveFeaturedCharacters(
    candidates,
    weeklyCounts,
    options.featuredTop,
    featuredCount,
  );
  if (featuredCharacters.length === 0) {
    return {
      characters: orderedCharacters,
      appliedMode: options.mode === 'ranked' ? 'ranked' : 'random',
    };
  }
  const featuredIds = new Set(featuredCharacters.map((character) => character.id));
  const tail = orderedCharacters.filter((character) => !featuredIds.has(character.id));

  return {
    characters: [...featuredCharacters, ...tail],
    featuredRow: {
      state: 'ready',
      count: featuredCharacters.length,
      source: options.featuredTop.source,
    },
    appliedMode: options.mode === 'ranked' ? 'ranked' : 'random',
  };
}
