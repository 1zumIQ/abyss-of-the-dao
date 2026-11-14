import { realmSortWeight } from './character';
import type { CharacterRecord } from './contracts';

export type WeeklySortableCharacter = Pick<CharacterRecord, 'id' | 'name' | 'realmTier'>;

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
