import { realmSortWeight } from './character';
import type { CharacterRecord } from './contracts';

/** `localeCompare(…, 'zh-CN')` as one collator instead of one per comparison. */
const ZH_CN_COLLATOR = new Intl.Collator('zh-CN');

export type WeeklySortableCharacter = Pick<CharacterRecord, 'id' | 'name' | 'realmTier'>;

/** The order of characters no count tells apart: realm, then name, then ID. */
export function compareCharactersByRealm(a: WeeklySortableCharacter, b: WeeklySortableCharacter): number {
  return realmSortWeight(a.realmTier) - realmSortWeight(b.realmTier)
    || ZH_CN_COLLATOR.compare(a.name, b.name)
    || a.id - b.id;
}

export function compareWeeklyCharacters(
  a: WeeklySortableCharacter,
  b: WeeklySortableCharacter,
  weeklyCounts: ReadonlyMap<number, number>,
): number {
  const countA = weeklyCounts.get(a.id)!;
  const countB = weeklyCounts.get(b.id)!;
  if (countA !== countB) return countA < countB ? 1 : -1;
  return compareCharactersByRealm(a, b);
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
