import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { characterPath, decodeCharacterRouteName, isCanonicalRouteName } from './paths';

describe('character route names', () => {
  it('reads back any well-formed name from the path it builds', () => {
    fc.assert(
      fc.property(fc.string({ unit: 'grapheme', maxLength: 16 }), (name) => {
        const segment = characterPath('v53', name).slice('/v53/characters/'.length);
        expect(segment).not.toContain('/');
        expect(decodeCharacterRouteName(segment)).toBe(name);
        expect(isCanonicalRouteName(segment, name)).toBe(true);
      }),
      { numRuns: 300, seed: 20261208 },
    );
  });
});
