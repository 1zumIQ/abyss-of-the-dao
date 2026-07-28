import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTopSource,
} from '@/modules/catalog/applause/client';
import {
  compareWeeklyCharacters,
  realmSortWeight,
  selectTopWeeklyCharacters,
} from '@daoyuan/catalog/character/domain';
import { normalizeSearchQuery } from '@daoyuan/catalog/search';
import type {
  GalleryCharacter,
  GalleryFeaturedRow,
  GalleryOrderMode,
} from '@/modules/catalog/gallery/contracts';
import {
  characterSearchRelevance,
  type GallerySearchTextByCharacterId,
} from './character-search';

export type { GalleryOrderMode } from '@/modules/catalog/gallery/contracts';

export interface WeeklyRanking {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  counts?: ReadonlyMap<number, number>;
}

export type GalleryFeaturedTop =
  | {
    state: 'ready';
    source: ApplauseFeaturedTopSource;
    characterIds: readonly number[];
  }
  | {
    state: 'unavailable';
  };

export interface GalleryOrderingOptions {
  mode: GalleryOrderMode;
  query: string;
  searchTextByCharacterId?: GallerySearchTextByCharacterId;
  shuffleSeed: number;
  weeklyRanking: WeeklyRanking;
  featuredTop?: GalleryFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
}

const EMPTY_SEARCH_TEXT_BY_CHARACTER_ID: GallerySearchTextByCharacterId =
  new Map();

export interface GalleryOrderingResult {
  characters: GalleryCharacter[];
  featuredRow?: GalleryFeaturedRow;
  appliedMode: 'legacy' | 'random' | 'ranked';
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

function stableRandomOrder(characters: readonly GalleryCharacter[], seed: number): GalleryCharacter[] {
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
  characters: readonly GalleryCharacter[],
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

function rankedOrder(
  characters: readonly GalleryCharacter[],
  query: string,
  weeklyCounts: ReadonlyMap<number, number>,
  searchTextByCharacterId: GallerySearchTextByCharacterId,
): GalleryCharacter[] {
  const relevance = new Map<GalleryCharacter, number>();
  for (const character of characters) {
    relevance.set(
      character,
      characterSearchRelevance(character, query, searchTextByCharacterId),
    );
  }

  return [...characters].sort((a, b) => {
    const relevanceDelta = relevance.get(a)! - relevance.get(b)!;
    if (relevanceDelta !== 0) return relevanceDelta;
    return compareWeeklyCharacters(a, b, weeklyCounts);
  });
}

function legacyOrder(
  characters: readonly GalleryCharacter[],
  query: string,
  searchTextByCharacterId: GallerySearchTextByCharacterId,
): GalleryCharacter[] {
  const relevance = new Map<GalleryCharacter, number>();
  for (const character of characters) {
    relevance.set(
      character,
      characterSearchRelevance(character, query, searchTextByCharacterId),
    );
  }

  return [...characters].sort((a, b) => {
    const relevanceDelta = relevance.get(a)! - relevance.get(b)!;
    if (relevanceDelta !== 0) return relevanceDelta;

    const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
    if (realmDelta !== 0) return realmDelta;

    const nameDelta = a.name.localeCompare(b.name, 'zh-CN');
    if (nameDelta !== 0) return nameDelta;
    return a.id - b.id;
  });
}

function isKnownColumnCount(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0;
}

function resolveFeaturedCharacters(
  candidates: readonly GalleryCharacter[],
  weeklyCounts: ReadonlyMap<number, number>,
  featuredTop: GalleryFeaturedTop | undefined,
  count: number,
): GalleryCharacter[] {
  if (featuredTop?.state !== 'ready') return [];

  if (featuredTop.source === 'current') {
    return selectTopWeeklyCharacters(candidates, weeklyCounts, count);
  }

  const candidatesById = new Map(candidates.map((character) => [character.id, character]));
  const featuredCharacters: GalleryCharacter[] = [];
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
  candidates: readonly GalleryCharacter[],
  options: GalleryOrderingOptions,
): GalleryOrderingResult {
  const effectiveMode = normalizeSearchQuery(options.query)
    ? 'legacy'
    : options.mode;
  const isLegacy = effectiveMode === 'legacy';
  const searchTextByCharacterId = options.searchTextByCharacterId
    ?? EMPTY_SEARCH_TEXT_BY_CHARACTER_ID;
  const fallbackCharacters = isLegacy
    ? legacyOrder(candidates, options.query, searchTextByCharacterId)
    : stableRandomOrder(candidates, options.shuffleSeed);
  const fallbackMode = isLegacy ? 'legacy' as const : 'random' as const;

  if (!options.featureEnabled && effectiveMode !== 'ranked') {
    return { characters: fallbackCharacters, appliedMode: fallbackMode };
  }

  if (options.weeklyRanking.state === 'idle' || options.weeklyRanking.state === 'loading') {
    return {
      characters: fallbackCharacters,
      ...(options.featureEnabled ? { featuredRow: { state: 'loading' as const } } : {}),
      appliedMode: fallbackMode,
    };
  }

  const weeklyCounts = completeWeeklyCounts(candidates, options.weeklyRanking);
  if (!weeklyCounts) {
    return { characters: fallbackCharacters, appliedMode: fallbackMode };
  }

  if (!options.featureEnabled) {
    if (effectiveMode === 'ranked') {
      return {
        characters: rankedOrder(
          candidates,
          options.query,
          weeklyCounts,
          searchTextByCharacterId,
        ),
        appliedMode: 'ranked',
      };
    }
    return { characters: fallbackCharacters, appliedMode: fallbackMode };
  }

  const orderedCharacters = effectiveMode === 'ranked'
    ? rankedOrder(
      candidates,
      options.query,
      weeklyCounts,
      searchTextByCharacterId,
    )
    : fallbackCharacters;
  const appliedMode = effectiveMode === 'ranked' ? 'ranked' as const : fallbackMode;
  if (options.featuredTop?.state !== 'ready') {
    return {
      characters: orderedCharacters,
      appliedMode,
    };
  }

  if (!isKnownColumnCount(options.featuredColumnCount)) {
    return {
      characters: orderedCharacters,
      featuredRow: { state: 'loading' },
      appliedMode,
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
      appliedMode,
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
    appliedMode,
  };
}
