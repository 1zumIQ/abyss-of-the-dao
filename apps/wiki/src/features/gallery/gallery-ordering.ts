import {
  APPLAUSE_FEATURED_TOP_LIMIT,
  type ApplauseFeaturedTopSource,
} from '@daoyuan/applause/domain';
import {
  compareWeeklyCharacters,
  realmSortWeight,
} from '@daoyuan/content/character/domain';
import { mixUint32 } from '@daoyuan/ui/stable-random';
import type { BuiltinGalleryCharacter, GalleryCharacter, GalleryFeaturedRow, GalleryOrderMode } from '@/features/gallery/gallery';

/** `localeCompare(…, 'zh-CN')` as one collator instead of one per comparison. */
const ZH_CN_COLLATOR = new Intl.Collator('zh-CN');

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
  searchActive: boolean;
  shuffleSeed: number;
  weeklyRanking: WeeklyRanking;
  featuredTop?: GalleryFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
}

export interface GalleryOrderingResult<Character extends GalleryCharacter = GalleryCharacter> {
  characters: Character[];
  featuredRow?: GalleryFeaturedRow;
  appliedMode: 'legacy' | 'random' | 'ranked';
}

function seededCharacterScore(seed: number, characterId: number): number {
  const lowBits = characterId >>> 0;
  const highBits = Math.floor(characterId / 0x1_0000_0000) >>> 0;
  return mixUint32((seed >>> 0) ^ mixUint32(lowBits) ^ Math.imul(highBits, 0x9e3779b1));
}

function stableRandomOrder(characters: readonly BuiltinGalleryCharacter[], seed: number): BuiltinGalleryCharacter[] {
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
  characters: readonly BuiltinGalleryCharacter[],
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
  characters: readonly BuiltinGalleryCharacter[],
  weeklyCounts: ReadonlyMap<number, number>,
): BuiltinGalleryCharacter[] {
  return [...characters].sort((a, b) => compareWeeklyCharacters(a, b, weeklyCounts));
}

function legacyOrder(
  characters: readonly BuiltinGalleryCharacter[],
): BuiltinGalleryCharacter[] {
  return [...characters].sort((a, b) => {
    const realmDelta = realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier);
    if (realmDelta !== 0) return realmDelta;

    const nameDelta = ZH_CN_COLLATOR.compare(a.name, b.name);
    if (nameDelta !== 0) return nameDelta;
    return a.id - b.id;
  });
}

function isKnownColumnCount(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0;
}

function resolveFeaturedCharacters(
  candidates: readonly BuiltinGalleryCharacter[],
  featuredTop: GalleryFeaturedTop | undefined,
  count: number,
): BuiltinGalleryCharacter[] {
  if (featuredTop?.state !== 'ready') return [];

  const candidatesById = new Map(candidates.map((character) => [character.id, character]));
  const featuredCharacters: BuiltinGalleryCharacter[] = [];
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
  candidates: readonly BuiltinGalleryCharacter[],
  options: GalleryOrderingOptions,
): GalleryOrderingResult<BuiltinGalleryCharacter> {
  if (options.searchActive) {
    return { characters: [...candidates], appliedMode: 'legacy' };
  }
  const effectiveMode = options.mode;
  const isLegacy = effectiveMode === 'legacy';
  const fallbackMode = isLegacy ? 'legacy' as const : 'random' as const;

  const weeklyCounts = effectiveMode === 'ranked'
    ? completeWeeklyCounts(candidates, options.weeklyRanking)
    : undefined;
  const orderedCharacters = weeklyCounts
    ? rankedOrder(candidates, weeklyCounts)
    : isLegacy
      ? legacyOrder(candidates)
      : stableRandomOrder(candidates, options.shuffleSeed);
  const appliedMode = weeklyCounts ? 'ranked' as const : fallbackMode;

  if (!options.featureEnabled) {
    return { characters: orderedCharacters, appliedMode };
  }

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
