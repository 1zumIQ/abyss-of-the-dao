import { describe, expect, it } from 'vitest';
import { WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/content/versioning/cards';
import fs from 'node:fs';
import { APPLAUSE_CHARACTERS } from '@daoyuan/content/character/registry';
import { catalogDataCardSourcePath } from '@daoyuan/data/paths';
import { decodeSourceBookEntries } from '@daoyuan/data/source-json';

import {
  WORKSHOP_CHARACTER_POOL_SLOTS,
  WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION,
  getWorkshopLegacyCharacterPools,
} from '@daoyuan/card-data/character-pools';
import {
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
} from '@daoyuan/domain/tavern/character-regex-contract';

describe('Workshop legacy character pools', () => {
  it.each(WORKSHOP_CHARACTER_POOL_CORE_VERSIONS)('uses the permanent applause identities for every %s candidate', (coreVersion) => {
    const entries = decodeSourceBookEntries(JSON.parse(fs.readFileSync(catalogDataCardSourcePath(coreVersion), 'utf8')));
    const sourceUids = new Set(entries.map(({ id }) => id));
    const identities = new Map(APPLAUSE_CHARACTERS.map((character) => [character.name, character.characterId]));
    const names = new Set(getWorkshopLegacyCharacterPools(coreVersion)!.flat().flatMap((candidate) => (
      candidate === '柳青螭,顾清清' ? ['柳青螭', '顾清清'] : [candidate]
    )));
    for (const name of names) {
      expect(identities.has(name), name).toBe(true);
      expect(sourceUids.has(identities.get(name)), name).toBe(true);
    }
  });

  it('publishes the exact eight-slot browser-safe pool for each supported core', () => {
    expect(WORKSHOP_CHARACTER_POOL_SLOTS).toEqual(
      WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT.members.map(({ slot }) => slot),
    );
    for (const coreVersion of WORKSHOP_CHARACTER_POOL_CORE_VERSIONS) {
      const pools = getWorkshopLegacyCharacterPools(coreVersion);
      expect(pools).toBe(
        WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION[coreVersion],
      );
      expect(pools).toHaveLength(WORKSHOP_CHARACTER_POOL_SLOTS.length);
      expect(pools?.every((pool) => pool.length > 0)).toBe(true);
      expect(Object.isFrozen(pools)).toBe(true);
      expect(pools?.every(Object.isFrozen)).toBe(true);
    }
    expect(getWorkshopLegacyCharacterPools('5.1.0')).toBeNull();
  });
});
