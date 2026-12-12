import fc from 'fast-check';
import { describe, expect, it } from 'vitest';

import { registrySnapshotPublicationSourceCodec } from './snapshot-publication';

const renewal = {
  kind: 'snapshot_renewal' as const,
  indexIdentity: { sha256: 'd'.repeat(64), byteLength: 4_096 },
};
const KNOWN = new Set(['kind', 'indexIdentity', '__proto__']);
const additionKeyArb = fc.string({ minLength: 1, maxLength: 6 }).filter((key) => !KNOWN.has(key));

describe('Registry publication source decoding', () => {
  it('strips any JSON additive field and decodes to the source without it', () => {
    fc.assert(
      fc.property(fc.dictionary(additionKeyArb, fc.jsonValue({ maxDepth: 2 }), { maxKeys: 3 }), (additions) => {
        expect(registrySnapshotPublicationSourceCodec.decode({ schemaVersion: 5, data: { ...additions, ...renewal } }))
          .toEqual({ schemaVersion: 5, data: renewal });
      }),
      { numRuns: 200, seed: 20261226 },
    );
  });

  it('accepts a source only when its raw bytes survive JSON unchanged, even in fields it strips', () => {
    fc.assert(
      fc.property(
        fc.dictionary(additionKeyArb, fc.anything({ maxDepth: 2, withNullPrototype: true, withBoxedValues: true }), { minKeys: 1, maxKeys: 3 }),
        (additions) => {
          const raw = { ...additions, ...renewal };
          const decoded = registrySnapshotPublicationSourceCodec.safeDecode({ schemaVersion: 5, data: raw });
          if (!decoded.success) return;
          // A null prototype is still plain JSON data; boxed values, NaN, -0 and the like are not.
          expect(JSON.parse(JSON.stringify(raw))).toEqual(raw);
        },
      ),
      { numRuns: 300, seed: 20261227 },
    );
  });
});
