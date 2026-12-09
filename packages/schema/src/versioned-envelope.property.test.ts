import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createVersionedEnvelopeCodec,
} from '@daoyuan/schema/versioned-envelope';

// A three-version lineage: v1 holds a short name, v2 adds tags, v3 lengthens
// the name and adds an optional note. v1's lower step is lossy (it drops the
// tags) and v2's frozen schema rejects a long name, so both exactness checks
// (schema admission and read-back) decide which version a writer may emit.
const dataSchemaV1 = z.strictObject({ name: z.string().max(4) });
const dataSchemaV2 = z.strictObject({ name: z.string().max(4), tags: z.array(z.string()) });
const dataSchemaV3 = z.strictObject({
  name: z.string().max(12),
  tags: z.array(z.string()),
  note: z.string().optional(),
});
type DataV3 = z.output<typeof dataSchemaV3>;
const envelopeSchemaV1 = createEnvelopeSchema(1, dataSchemaV1);
const envelopeSchemaV2 = createEnvelopeSchema(2, dataSchemaV2);

const codec = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: dataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    envelopeSchemaV1,
    envelopeSchemaV2,
    createEnvelopeSchema(3, dataSchemaV3),
  ]),
  migrate: (persisted): DataV3 => (persisted.schemaVersion === 1
    ? { ...persisted.data, tags: [] }
    : persisted.data),
  downlevel: [
    { schemaVersion: 1, envelopeSchema: envelopeSchemaV1, lower: ({ name }) => ({ name }) },
    { schemaVersion: 2, envelopeSchema: envelopeSchemaV2, lower: ({ name, tags }) => ({ name, tags }) },
  ],
});
const VERSIONS = [1, 2, 3] as const;

const textArb = fc.oneof(
  fc.string({ maxLength: 14 }),
  fc.constantFrom('', '道源', 'a\u0000b', '\u{1F600}', 'abcd', 'abcde'),
);
// Data without explicit `undefined` members: what JSON can carry.
const dataArb: fc.Arbitrary<DataV3> = fc.record(
  {
    name: textArb.filter((name) => name.length <= 12),
    tags: fc.array(textArb, { maxLength: 3 }),
    note: textArb,
  },
  { requiredKeys: ['name', 'tags'] },
);

function encodesAt(version: 1 | 2 | 3, data: DataV3): boolean {
  try {
    codec.encodeAt(version, data);
    return true;
  } catch (error) {
    if (!(error instanceof TypeError)) throw error;
    return false;
  }
}

describe('versioned envelope lineage invariants', () => {
  it('emits the lowest version that holds the data, and every emitted version reads back to it', () => {
    fc.assert(
      fc.property(dataArb, (data) => {
        const encoded = codec.encode(data);
        const representable = VERSIONS.filter((version) => encodesAt(version, data));

        expect(encoded.schemaVersion).toBe(representable[0]);
        expect(codec.decode(encoded).data).toEqual(data);
        for (const version of representable) {
          expect(codec.decode(codec.encodeAt(version, data)).data).toEqual(data);
        }
        const fromJson = codec.safeDecodeJson(codec.encodeJson(data));
        expect(fromJson.success && fromJson.data.data).toEqual(data);
      }),
      { numRuns: 200, seed: 20261210 },
    );
  });

  it('reads every historical envelope of the lineage into valid current data', () => {
    const historicalArb = fc.oneof(
      fc.record({ schemaVersion: fc.constant(1), data: fc.record({ name: textArb.filter((name) => name.length <= 4) }) }),
      fc.record({
        schemaVersion: fc.constant(2),
        data: fc.record({ name: textArb.filter((name) => name.length <= 4), tags: fc.array(textArb, { maxLength: 3 }) }),
      }),
    );
    fc.assert(
      fc.property(historicalArb, (historical) => {
        const decoded = codec.decode(historical);
        expect(decoded.schemaVersion).toBe(3);
        expect(dataSchemaV3.safeParse(decoded.data).success).toBe(true);
        // Re-encoding a migrated value emits the version it came from or a lower one.
        expect(codec.encode(decoded.data).schemaVersion).toBeLessThanOrEqual(historical.schemaVersion);
      }),
      { numRuns: 100, seed: 20261211 },
    );
  });

  it('round-trips every current value through a current-only codec and refuses any other version', () => {
    const current = createCurrentVersionedEnvelopeCodec({ schemaVersion: 3, dataSchema: dataSchemaV3 });
    fc.assert(
      fc.property(dataArb, fc.integer({ min: -2, max: 6 }), (data, otherVersion) => {
        expect(current.decode(current.encode(data))).toEqual({ schemaVersion: 3, data });
        expect(current.decodeJson(current.encodeJson(data)).data).toEqual(data);
        if (otherVersion !== 3) {
          expect(current.safeDecode({ schemaVersion: otherVersion, data }).success).toBe(false);
        }
      }),
      { numRuns: 100, seed: 20261212 },
    );
  });

  it('accepts a down-level registration list for every list of up to three versions exactly when it ascends below current', () => {
    const candidates = [0, 1, 1.5, 2, 3, 4] as const;
    const lists: number[][] = [[]];
    for (const a of candidates) {
      lists.push([a]);
      for (const b of candidates) {
        lists.push([a, b]);
        for (const c of candidates) lists.push([a, b, c]);
      }
    }
    for (const versions of lists) {
      const valid = versions.every((version, index) => (
        Number.isInteger(version) && version >= 1 && version < 3
        && (index === 0 || version > versions[index - 1]!)
      ));
      const create = () => createVersionedEnvelopeCodec({
        schemaVersion: 3,
        dataSchema: dataSchemaV3,
        persistedSchema: createEnvelopeSchema(3, dataSchemaV3),
        downlevel: versions.map((schemaVersion) => ({
          schemaVersion,
          envelopeSchema: envelopeSchemaV1,
          lower: ({ name }: DataV3) => ({ name }),
        })),
      });
      if (valid) expect(create).not.toThrow();
      else expect(create).toThrow(TypeError);
    }
  });

  // Counterexample: `{ name: '', tags: [], note: undefined }` encodes as
  // `{"schemaVersion":3,"data":{"name":"","tags":[]}}`, while the JSON-equal
  // `{ name: '', tags: [] }` encodes at v1. The read-back comparison counts an
  // explicit `undefined` member that JSON drops, so a JSON writer emits a
  // version an older reader cannot read although v1 holds the same bytes.
  it.fails('chooses a JSON wire version from the JSON-observable value alone', () => {
    const withUndefinedArb = fc.record({
      name: textArb.filter((name) => name.length <= 12),
      tags: fc.array(textArb, { maxLength: 3 }),
      note: fc.option(textArb, { nil: undefined }),
    });
    fc.assert(
      fc.property(withUndefinedArb, (data) => {
        const observable = JSON.parse(JSON.stringify(data)) as DataV3;
        expect(codec.encodeJson(data)).toBe(codec.encodeJson(observable));
      }),
      { numRuns: 100, seed: 20261213 },
    );
  });
});
