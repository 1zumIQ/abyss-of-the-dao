import type { ApplauseWeeklyRankingSnapshot } from '@daoyuan/applause/client/store-contract';
import { APPLAUSE_FEATURED_TOP_LIMIT, type ApplauseFeaturedTop } from '@daoyuan/applause/domain';
import {
  compareCharactersByRealm,
  compareWeeklyCharacters,
} from '@daoyuan/content/character/domain';
import { mixUint32 } from '@daoyuan/ui/stable-random';
import type { BuiltinGalleryCharacter, GalleryCharacter, GalleryOrderMode } from '@/features/gallery/gallery';

export type WeeklyRanking = Pick<ApplauseWeeklyRankingSnapshot, 'state' | 'counts'>;

export interface GalleryOrderingOptions {
  mode: GalleryOrderMode;
  searchActive: boolean;
  /** The document's random seed; null in server markup and while it hydrates. */
  shuffleSeed: number | null;
  /** Read only by the `ranked` mode. */
  weeklyRanking?: WeeklyRanking;
  featuredTop?: ApplauseFeaturedTop;
  featuredColumnCount?: number;
  featureEnabled: boolean;
}

export interface GalleryOrderingResult<Character extends GalleryCharacter = GalleryCharacter> {
  characters: Character[];
  /** Leading characters of the previous week's Top; 0 without a featured row. */
  featuredCount: number;
  /** The document's seed replaces this order as soon as it hydrates. */
  provisional: boolean;
  appliedMode: 'legacy' | 'random' | 'ranked';
}

/** The candidates' own order: search relevance, or the Workshop gallery's index. */
export function sourceGalleryOrder<Character extends GalleryCharacter>(
  candidates: readonly Character[],
): GalleryOrderingResult<Character> {
  return { characters: [...candidates], featuredCount: 0, provisional: false, appliedMode: 'legacy' };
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
  weeklyRanking: WeeklyRanking | undefined,
): ReadonlyMap<number, number> | undefined {
  const counts = weeklyRanking?.counts;
  if (weeklyRanking?.state !== 'ready' || !counts) return undefined;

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
  return [...characters].sort(compareCharactersByRealm);
}

function isKnownColumnCount(value: number | undefined): value is number {
  return Number.isSafeInteger(value) && (value ?? 0) > 0;
}

function resolveFeaturedCharacters(
  candidates: readonly BuiltinGalleryCharacter[],
  featuredTop: ApplauseFeaturedTop | undefined,
  count: number,
): BuiltinGalleryCharacter[] {
  if (featuredTop?.state !== 'ready') return [];

  const candidatesById = new Map(candidates.map((character) => [character.id, character]));
  const featuredCharacters: BuiltinGalleryCharacter[] = [];
  const seenIds = new Set<number>();
  for (const { characterId } of featuredTop.characters) {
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
  { mode, searchActive, shuffleSeed, weeklyRanking, featuredTop, featuredColumnCount, featureEnabled }: GalleryOrderingOptions,
): GalleryOrderingResult<BuiltinGalleryCharacter> {
  if (searchActive) return sourceGalleryOrder(candidates);
  // Server markup knows neither the document's seed nor its columns, so it
  // lists the traditional order without a featured row, whatever mode the
  // address names.
  if (shuffleSeed === null) {
    return { characters: legacyOrder(candidates), featuredCount: 0, provisional: true, appliedMode: 'legacy' };
  }

  const weeklyCounts = mode === 'ranked' ? completeWeeklyCounts(candidates, weeklyRanking) : undefined;
  const orderedCharacters = weeklyCounts
    ? rankedOrder(candidates, weeklyCounts)
    : mode === 'legacy'
      ? legacyOrder(candidates)
      : stableRandomOrder(candidates, shuffleSeed);
  // The row is as wide as the measured columns, which the grid reports before its first paint.
  const featuredCharacters = featureEnabled && isKnownColumnCount(featuredColumnCount)
    ? resolveFeaturedCharacters(candidates, featuredTop, Math.min(featuredColumnCount, APPLAUSE_FEATURED_TOP_LIMIT))
    : [];
  const featuredIds = new Set(featuredCharacters.map((character) => character.id));

  return {
    characters: [
      ...featuredCharacters,
      ...orderedCharacters.filter((character) => !featuredIds.has(character.id)),
    ],
    featuredCount: featuredCharacters.length,
    provisional: false,
    appliedMode: weeklyCounts ? 'ranked' : mode === 'legacy' ? 'legacy' : 'random',
  };
}
