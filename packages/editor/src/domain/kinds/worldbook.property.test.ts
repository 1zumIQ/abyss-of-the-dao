import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { IMAGE_NAME_MAX_LENGTH } from '@daoyuan/content/images/limits';
import { workshopEntryTextSchema } from '@daoyuan/domain/dymod/content-text';
import { workshopDymodEntityDisplayNameSchemaV1 } from '@daoyuan/domain/dymod/identity-contracts';

import { deriveTavernWorldbookImportDisplayName } from './worldbook';

// Pieces that exercise trimming, astral code points across the capacity
// boundary, and combining marks that NFC may or may not compose.
const pieceArb = fc.constantFrom(
  'a', 'Z', ' ', '\t', '\n', '　', '名', '😀', '𠀋', 'é', 'q́', '́', '가', ':',
);
const commentArb = fc.tuple(
  fc.array(pieceArb, { maxLength: 6 }),
  fc.constantFrom(0, IMAGE_NAME_MAX_LENGTH - 2, IMAGE_NAME_MAX_LENGTH - 1, IMAGE_NAME_MAX_LENGTH, IMAGE_NAME_MAX_LENGTH + 1),
  fc.constantFrom('名', 'a', '😀'),
  fc.array(pieceArb, { maxLength: 12 }),
).map(([head, fill, filler, tail]) => [...head, filler.repeat(Math.ceil(fill / filler.length)), ...tail]
  .join('')
  .normalize('NFC'))
  .filter((comment) => workshopEntryTextSchema.safeParse(comment).success);

describe('Tavern Worldbook import display name', () => {
  it('derives a valid Draft display name that prefixes the trimmed memo', () => {
    fc.assert(
      fc.property(commentArb, (comment) => {
        const displayName = deriveTavernWorldbookImportDisplayName(comment);
        const trimmed = comment.trim();

        expect(trimmed.startsWith(displayName)).toBe(true);
        if (trimmed.length <= IMAGE_NAME_MAX_LENGTH) expect(displayName).toBe(trimmed);
        if (trimmed === '') expect(displayName).toBe('');
        else expect(workshopDymodEntityDisplayNameSchemaV1.safeParse(displayName).success).toBe(true);
      }),
      { numRuns: 300, seed: 20261211 },
    );
  });

  it('is idempotent: a derived name derives itself', () => {
    fc.assert(
      fc.property(commentArb, (comment) => {
        const displayName = deriveTavernWorldbookImportDisplayName(comment);
        expect(deriveTavernWorldbookImportDisplayName(displayName)).toBe(displayName);
      }),
      { numRuns: 200, seed: 20261212 },
    );
  });
});
