import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import {
  buildPrivateImageBlobPathname,
  isAuthenticPrivateImageBlobPathname,
  parsePrivateImageBlobPathname,
} from './pathnames';

// UUIDv7 in any hex letter case, as a caller may hold one.
const uuidV7Arb = fc.uuid({ version: 7 }).chain((uuid) => fc.boolean().map((upper) => (upper ? uuid.toUpperCase() : uuid)));
const sha256Arb = fc.stringMatching(/^[0-9a-f]{64}$/u);
const inputArb = fc.record({
  packageRecordId: uuidV7Arb,
  draftId: uuidV7Arb,
  privateObjectId: uuidV7Arb,
  sha256: sha256Arb,
});

function buildOrNull(input: Parameters<typeof buildPrivateImageBlobPathname>[0]): string | null {
  try {
    return buildPrivateImageBlobPathname(input);
  } catch {
    return null;
  }
}

describe('Workshop private image pathnames', () => {
  it('parses every pathname it builds back to its input and authenticates it under any draft', () => {
    fc.assert(
      fc.property(inputArb, uuidV7Arb, (input, otherDraftId) => {
        const pathname = buildOrNull(input);
        if (pathname === null) return;
        expect(parsePrivateImageBlobPathname(pathname)).toEqual(input);
        expect(isAuthenticPrivateImageBlobPathname(pathname, input)).toBe(true);
        expect(isAuthenticPrivateImageBlobPathname(buildOrNull({ ...input, draftId: otherDraftId.toLowerCase() }) ?? '', input))
          .toBe(true);
      }),
      { numRuns: 200, seed: 20261221 },
    );
  });

  it('builds a pathname for every canonical lowercase identity', () => {
    fc.assert(
      fc.property(inputArb, (input) => {
        const canonical = {
          ...input,
          packageRecordId: input.packageRecordId.toLowerCase(),
          draftId: input.draftId.toLowerCase(),
          privateObjectId: input.privateObjectId.toLowerCase(),
        };
        expect(buildOrNull(canonical)).not.toBeNull();
      }),
      { numRuns: 100, seed: 20261222 },
    );
  });

  it('authenticates no pathname whose package, object or content address differs', () => {
    fc.assert(
      fc.property(inputArb, inputArb, fc.constantFrom('packageRecordId', 'privateObjectId', 'sha256'), (input, other, field) => {
        const canonical = (value: typeof input) => ({
          ...value,
          packageRecordId: value.packageRecordId.toLowerCase(),
          draftId: value.draftId.toLowerCase(),
          privateObjectId: value.privateObjectId.toLowerCase(),
        });
        const expected = canonical(input);
        const changed = { ...expected, [field]: canonical(other)[field] };
        fc.pre(changed[field] !== expected[field]);
        expect(isAuthenticPrivateImageBlobPathname(buildPrivateImageBlobPathname(changed), expected)).toBe(false);
      }),
      { numRuns: 100, seed: 20261223 },
    );
  });
});
