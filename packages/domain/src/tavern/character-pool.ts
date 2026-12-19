import { getApplauseCharacterByName } from '@daoyuan/content/character/registry';
import { participatesInPool } from '@daoyuan/domain/entry-content/kind-content';
import type { WorkshopEntryContent } from '@daoyuan/domain/entry-content';
import {
  mapCharacterPoolSlots,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  type WorkshopLegacyCharacterPools,
} from './character-regex-contract';

export type PoolCharacter = Pick<WorkshopEntryContent<'character'>, 'displayName' | 'injection'>;
type Participation = Pick<PoolCharacter, 'injection'>;

/** Only enabled entries of installed owners reach the pool. Missing flags are enabled. */
export function eligibleForSlot(entry: Participation, slot: number) {
  return participatesInPool(entry.injection, WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members[slot]!.pool);
}

/** The same eligible physical source supplies both the candidate and its scan keys. */
export function eligibleBuiltinForSlot<T extends Participation>(
  builtins: ReadonlyMap<number, T>,
  name: string,
  slot: number,
) {
  const identity = getApplauseCharacterByName(name);
  const source = identity && builtins.get(identity.characterId);
  return source && eligibleForSlot(source, slot) ? source : undefined;
}

export function distinctCharacterNames(names: readonly string[]) {
  return Object.freeze([...new Set(names)].sort());
}

/** Built-ins retain their published memberships. Only additions join every eligible slot. */
export function characterPoolCandidates(
  pools: WorkshopLegacyCharacterPools,
  builtins: ReadonlyMap<number, Participation>,
  additions: readonly PoolCharacter[],
): WorkshopLegacyCharacterPools {
  return mapCharacterPoolSlots((_, slot) => {
    const enabled = (name: string) => eligibleBuiltinForSlot(builtins, name, slot) !== undefined;
    return distinctCharacterNames([
      // 5.2 shipped the pair as one literal choice.
      ...pools[slot]!.filter(name => name === '柳青螭,顾清清' ? enabled('柳青螭') && enabled('顾清清') : enabled(name)),
      ...additions.filter(entry => eligibleForSlot(entry, slot)).map(entry => entry.displayName),
    ]);
  });
}

/** Assign each name once. The card builder checks completeness and Tavern supplies seeded priorities. */
export function matchCharacterPoolSlots(ordered: WorkshopLegacyCharacterPools) {
  const slotOrder = ordered.map((_, index) => index).sort(
    (left, right) => ordered[left]!.length - ordered[right]!.length
      || left - right,
  );
  const ownerByCandidate = new Map<string, number>();
  const selectedBySlot = Array<string | undefined>(ordered.length).fill(undefined);

  const assign = (slot: number, visited: Set<string>): boolean => {
    for (const candidate of ordered[slot]!) {
      if (visited.has(candidate)) continue;
      visited.add(candidate);
      const owner = ownerByCandidate.get(candidate);
      if (owner !== undefined && !assign(owner, visited)) continue;
      ownerByCandidate.set(candidate, slot);
      selectedBySlot[slot] = candidate;
      return true;
    }
    return false;
  };

  // A failed augmenting path leaves earlier matches intact. Other slots
  // can still be filled with distinct names from their own candidate pools.
  for (const slot of slotOrder) {
    assign(slot, new Set());
  }
  return selectedBySlot;
}
