import { describe, expect, it } from 'vitest';
import { WORKSHOP_CHARACTER_POOL_CORE_VERSIONS } from '@daoyuan/catalog/versioning/cards';

import {
  WORKSHOP_CHARACTER_POOL_SLOTS,
  WORKSHOP_LEGACY_CHARACTER_POOLS_BY_CORE_VERSION,
  WORKSHOP_TAVERN_CHARACTER_REGEX_CONTRACT,
  getWorkshopLegacyCharacterPools,
} from '@daoyuan/catalog-data/workshop-character-pools';

describe('Workshop legacy character pools', () => {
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
