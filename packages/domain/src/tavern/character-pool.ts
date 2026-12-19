import { getApplauseCharacterById } from '@daoyuan/content/character/registry';
import type { WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import { WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT } from './character-regex-contract';

export type PoolCharacter = Pick<WorkshopEntryContent<'character'>, 'displayName' | 'injection'>;

export type BuiltinPoolOverrides = ReadonlyMap<number, PoolCharacter['injection']>;

export function eligibleForSlot(entry: Pick<PoolCharacter, 'injection'>, slot: number) {
  return entry.injection?.[WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.pool] !== false;
}

export function distinctCharacterNames(names: readonly string[]) {
  return Object.freeze([...new Set(names)].sort());
}

/** Built-ins retain their published slot memberships. Only additions join every eligible slot. */
export function characterPoolCandidates(
  pools: readonly (readonly string[])[],
  enabledUids: Iterable<number>,
  overrides: BuiltinPoolOverrides,
  additions: readonly PoolCharacter[],
) {
  const builtins = new Map<string, Pick<PoolCharacter, 'injection'>>();
  for (const uid of enabledUids) {
    const character = getApplauseCharacterById(uid);
    if (character) builtins.set(character.name, { injection: overrides.get(uid) });
  }
  return pools.map((pool, slot) => {
    function enabled(name: string) {
      const entry = builtins.get(name);
      return entry !== undefined && eligibleForSlot(entry, slot);
    }
    return distinctCharacterNames([
      // 5.2 shipped the pair as one literal choice.
      ...pool.filter(name => name === '柳青螭,顾清清' ? enabled('柳青螭') && enabled('顾清清') : enabled(name)),
      ...additions.filter(entry => eligibleForSlot(entry, slot)).map(entry => entry.displayName),
    ]);
  });
}
