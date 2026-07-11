import { realmSortWeight, type CharacterRecord } from './character';
import { characterSearchRelevance } from './characterSearch';

export type GalleryOrderMode = 'discovery' | 'ranked';

export interface WeeklyRanking {
  state: 'idle' | 'loading' | 'ready' | 'failed';
  counts?: ReadonlyMap<number, number>;
}

export type GalleryFeaturedRow =
  | { state: 'loading' }
  | { state: 'ready'; count: number };

export interface GalleryOrderingOptions {
  mode: GalleryOrderMode;
  query: string;
  shuffleSeed: number;
  weeklyRanking: WeeklyRanking;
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

function compareWeekly(
  a: CharacterRecord,
  b: CharacterRecord,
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
    return compareWeekly(a, b, weeklyCounts);
  });
}

function isKnownColumnCount(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0;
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

  if (options.mode === 'ranked') {
    const characters = rankedOrder(candidates, options.query, weeklyCounts);
    if (!options.featureEnabled) return { characters, appliedMode: 'ranked' };

    return {
      characters,
      featuredRow: isKnownColumnCount(options.featuredColumnCount)
        ? { state: 'ready', count: Math.min(options.featuredColumnCount, characters.length) }
        : { state: 'loading' },
      appliedMode: 'ranked',
    };
  }

  if (!isKnownColumnCount(options.featuredColumnCount)) {
    return {
      characters: randomCharacters,
      featuredRow: { state: 'loading' },
      appliedMode: 'random',
    };
  }

  const featuredCount = Math.min(options.featuredColumnCount, candidates.length);
  const featuredCharacters = [...candidates]
    .sort((a, b) => compareWeekly(a, b, weeklyCounts))
    .slice(0, featuredCount);
  const featuredIds = new Set(featuredCharacters.map((character) => character.id));
  const randomTail = randomCharacters.filter((character) => !featuredIds.has(character.id));

  return {
    characters: [...featuredCharacters, ...randomTail],
    featuredRow: { state: 'ready', count: featuredCount },
    appliedMode: 'random',
  };
}
