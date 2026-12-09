import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  applauseCharacterIdOfEntry,
  builtinWikiEntryId,
  builtinWikiEntryNumber,
  sameWikiEntryReference,
  wikiEntryIdSchema,
  wikiEntryReferenceKey,
  wikiEntryReferenceSchema,
  type WikiEntryReference,
} from './identity';

const MAX_RECORD = 999_999_999;

describe('builtin Wiki entry IDs', () => {
  it('reads back every record number it writes, and writes none outside 0..999999999', () => {
    const numberArb = fc.oneof(
      fc.integer({ min: 0, max: MAX_RECORD }),
      fc.constantFrom(0, 1, 9, 10, MAX_RECORD, MAX_RECORD + 1, -1, 0.5, Number.NaN, Infinity, -0),
      fc.double(),
    );
    fc.assert(
      fc.property(numberArb, (number) => {
        const inRange = Number.isInteger(number) && number >= 0 && number <= MAX_RECORD;
        if (!inRange) {
          expect(() => builtinWikiEntryId(number)).toThrow(RangeError);
          return;
        }
        const id = builtinWikiEntryId(number);
        expect(wikiEntryIdSchema.safeParse(id).success).toBe(true);
        expect(builtinWikiEntryNumber(id)).toBe(number === 0 ? 0 : number);
      }),
      { numRuns: 300, seed: 20261229 },
    );
  });

  it('reads a number only from the canonical spelling of an ID', () => {
    const textArb = fc.oneof(
      fc.stringMatching(/^wiki:[0-9]{0,11}$/u),
      fc.stringMatching(/^(?:wiki|workshop|Wiki):[-+0-9a-f ]{0,6}$/u),
      fc.string({ maxLength: 12 }),
    );
    fc.assert(
      fc.property(textArb, (text) => {
        const number = builtinWikiEntryNumber(text);
        if (number === null) return;
        expect(builtinWikiEntryId(number)).toBe(text);
        expect(applauseCharacterIdOfEntry({ kind: 'character', id: text })).toBe(number > 0 ? number : null);
        expect(applauseCharacterIdOfEntry({ kind: 'lore', id: text })).toBeNull();
      }),
      { numRuns: 300, seed: 20261230 },
    );
  });
});

describe('Wiki entry reference keys', () => {
  const hex = (length: number) => fc.string({ unit: fc.constantFrom(...'0123456789abcdef'), minLength: length, maxLength: length });
  const referenceArb: fc.Arbitrary<WikiEntryReference> = fc.record({
    // Dataset IDs that share prefixes and end where an entry ID could begin.
    datasetId: fc.oneof(
      fc.constantFrom('builtin:v55', 'builtin:v5', 'workshop:dlc:a', 'workshop:dlc:a.b', 'builtin:wiki:1', 'workshop:x'),
      fc.stringMatching(/^(?:builtin|workshop):\S{1,8}$/u),
    ),
    id: fc.oneof(
      fc.integer({ min: 0, max: 12 }).map(builtinWikiEntryId),
      fc.tuple(hex(8), hex(4), hex(4), hex(4), hex(12)).map((parts) => `workshop:${parts.join('-')}`),
    ),
  }).filter((reference) => wikiEntryReferenceSchema.safeParse(reference).success);

  it('gives two valid references the same key exactly when they are the same reference', () => {
    fc.assert(
      fc.property(referenceArb, referenceArb, (left, right) => {
        expect(wikiEntryReferenceKey(left) === wikiEntryReferenceKey(right)).toBe(sameWikiEntryReference(left, right));
      }),
      { numRuns: 300, seed: 20261231 },
    );
  });
});
