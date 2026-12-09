import fc from 'fast-check';
import {
  VERSION_DEFINITIONS,
  WORKSHOP_CHARACTER_POOL_CORE_VERSIONS,
} from '@daoyuan/content/versioning/cards';
import { describe, expect, it } from 'vitest';

import { getWorkshopLegacyCharacterPools } from '@daoyuan/card-data/character-pools';

const poolCores = new Set<string>(WORKSHOP_CHARACTER_POOL_CORE_VERSIONS);
const OBJECT_PROTOTYPE_NAMES = [...new Set(['__proto__', ...Object.getOwnPropertyNames(Object.prototype)])];

describe('Workshop legacy character pool lookup', () => {
  it('for every registered card and every Object.prototype name, has pools exactly for the cards that declare them', () => {
    for (const key of [...VERSION_DEFINITIONS.cards.map(({ coreVersion }) => coreVersion), ...OBJECT_PROTOTYPE_NAMES]) {
      expect(getWorkshopLegacyCharacterPools(key) !== null, key).toBe(poolCores.has(key));
    }
  });

  it('has no pools for a core version no card declares them for', () => {
    fc.assert(
      fc.property(
        fc.oneof(
          fc.tuple(fc.nat(9), fc.nat(9), fc.nat(9)).map((parts) => parts.join('.')),
          fc.string({ maxLength: 8 }),
        ),
        (key) => {
          expect(getWorkshopLegacyCharacterPools(key) !== null).toBe(poolCores.has(key));
        },
      ),
      { numRuns: 300, seed: 20261208 },
    );
  });
});
