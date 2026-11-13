import { describe, expect, expectTypeOf, it } from 'vitest';
import { z } from 'zod';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createSingleVersionEnvelopeCodec,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
  lowestRepresentableDownlevel,
  type SchemaEnvelope,
} from '@daoyuan/schema/versioned-envelope';

const legacySchema = z.object({
  schemaVersion: z.literal(1),
  name: z.string(),
});
const currentDataSchema = z.object({
  name: z.string(),
  enabled: z.boolean(),
});
const currentSchema = createEnvelopeSchema(2, currentDataSchema);
const codec = createVersionedEnvelopeCodec({
  schemaVersion: 2,
  dataSchema: currentDataSchema,
  persistedSchema: z.discriminatedUnion('schemaVersion', [legacySchema, currentSchema]),
  migrate: (persisted) => persisted.schemaVersion === 1
    ? { name: persisted.name, enabled: true }
    : persisted.data,
});

describe('versioned envelope codec', () => {
  it('accepts only its current Envelope when no historical lifecycle exists', () => {
    const currentCodec = createCurrentVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema: z.strictObject({ name: z.string() }),
    });

    expect(currentCodec.decode({ schemaVersion: 2, data: { name: '道源' } })).toEqual({
      schemaVersion: 2,
      data: { name: '道源' },
    });
    expect(currentCodec.safeDecode({ schemaVersion: 1, data: { name: '道源' } }).success)
      .toBe(false);
  });

  it('applies current normalization once and preserves inferred data and version types', () => {
    const currentCodec = createCurrentVersionedEnvelopeCodec({
      schemaVersion: 7,
      dataSchema: z.object({
        value: z.number().transform((value) => value + 1),
        enabled: z.boolean().default(false),
      }),
    });
    const input = { schemaVersion: 7, data: { value: 2, extra: 'discarded' }, extra: 'discarded' };
    const expected = { schemaVersion: 7, data: { value: 3, enabled: false } };
    expect(currentCodec.decode(input)).toEqual(expected);
    const safe = currentCodec.safeDecode(input);
    expect(safe).toEqual({ success: true, data: expected });
    expect(currentCodec.encode({ value: 2, enabled: false })).toEqual(expected);

    type Current = SchemaEnvelope<7, { value: number; enabled: boolean }>;
    expectTypeOf<ReturnType<typeof currentCodec.decode>>().toEqualTypeOf<Current>();
    expectTypeOf(currentCodec.encode).parameter(0).toEqualTypeOf<Current['data']>();
    expectTypeOf(currentCodec.currentSchema.shape.data).toEqualTypeOf<z.ZodType<Current['data']>>();
    if (safe.success) expectTypeOf(safe.data).toEqualTypeOf<Current>();
  });

  it('retains current-only boundary and writer validation', () => {
    const currentCodec = createCurrentVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema: z.object({ count: z.number().int().nonnegative() }),
    });
    expect(currentCodec.safeDecode({ schemaVersion: 3, data: { count: 1 } }).success).toBe(false);
    expect(currentCodec.safeDecode({ schemaVersion: 2, data: {} }).success).toBe(false);
    expect(currentCodec.safeDecodeJsonOrLegacyScalar('legacy').success).toBe(false);
    expect(() => currentCodec.encode({ count: -1 })).toThrow(z.ZodError);
  });

  it('reads a single persisted version like an explicit one-version lineage', () => {
    const dataSchema = z.object({ count: z.number().int().nonnegative() });
    const singleCodec = createSingleVersionEnvelopeCodec({ schemaVersion: 1, dataSchema });
    const explicitCodec = createVersionedEnvelopeCodec({
      schemaVersion: 1,
      dataSchema,
      persistedSchema: createEnvelopeSchema(1, dataSchema),
      migrate: (persisted) => persisted.data,
    });
    for (const input of [
      { schemaVersion: 1, data: { count: 2, extra: true } },
      { schemaVersion: 1, data: { count: -1 } },
      { schemaVersion: 2, data: { count: 2 } },
      { count: 2 },
    ]) {
      expect(singleCodec.safeDecode(input)).toEqual(explicitCodec.safeDecode(input));
    }
    expect(singleCodec.encode({ count: 3 })).toEqual({ schemaVersion: 1, data: { count: 3 } });
    expect(() => singleCodec.encode({ count: -1 })).toThrow(z.ZodError);
    expectTypeOf(singleCodec.decode).returns.toEqualTypeOf<SchemaEnvelope<1, { count: number }>>();
  });

  it('normalizes current data once and migrated data against the current schema', () => {
    const dataSchema = z.object({ value: z.number().transform((value) => value + 1) });
    const singleCodec = createSingleVersionEnvelopeCodec({ schemaVersion: 2, dataSchema });
    const lineageCodec = createVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema,
      persistedSchema: z.discriminatedUnion('schemaVersion', [
        createEnvelopeSchema(1, z.object({ value: z.number() })),
        createEnvelopeSchema(2, dataSchema),
      ]),
      migrate: (persisted) => persisted.data,
    });
    for (const currentCodec of [singleCodec, lineageCodec]) {
      expect(currentCodec.decode({ schemaVersion: 2, data: { value: 1 } }).data).toEqual({ value: 2 });
    }
    expect(lineageCodec.decode({ schemaVersion: 1, data: { value: 1 } }).data).toEqual({ value: 2 });
  });

  it('validates migrated values against the current schema', () => {
    const migrationCodec = createVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema: z.object({ count: z.number().int().nonnegative() }),
      persistedSchema: createEnvelopeSchema(1, z.string()),
      migrate: (persisted) => ({ count: Number(persisted.data) }),
    });
    expect(migrationCodec.decode({ schemaVersion: 1, data: '2' }).data.count).toBe(2);
    expect(migrationCodec.safeDecode({ schemaVersion: 1, data: '-1' }).success).toBe(false);

    // Current data that migrate changes is validated again.
    const normalizingCodec = createVersionedEnvelopeCodec({
      schemaVersion: 1,
      dataSchema: z.object({ count: z.number().int().nonnegative() }),
      persistedSchema: createEnvelopeSchema(1, z.object({ count: z.number() })),
      migrate: (persisted) => ({ count: Math.trunc(persisted.data.count) }),
    });
    expect(normalizingCodec.decode({ schemaVersion: 1, data: { count: 1.5 } }).data).toEqual({ count: 1 });
    expect(normalizingCodec.safeDecode({ schemaVersion: 1, data: { count: -1.5 } }).success).toBe(false);
  });

  it('normalizes every supported version into the current envelope', () => {
    expect(codec.decode({ schemaVersion: 1, name: '道源', futureLegacyField: true })).toEqual({
      schemaVersion: 2,
      data: { name: '道源', enabled: true },
    });
    expect(codec.decode({
      schemaVersion: 2,
      data: { name: '道源', enabled: false, futureDataField: true },
      futureEnvelopeField: true,
    })).toEqual({
      schemaVersion: 2,
      data: { name: '道源', enabled: false },
    });
  });

  it('encodes only the canonical current envelope', () => {
    expect(codec.encode({ name: '道源', enabled: true })).toEqual({
      schemaVersion: 2,
      data: { name: '道源', enabled: true },
    });
    expect(codec.encodeJson({ name: '道源', enabled: true })).toBe(
      '{"schemaVersion":2,"data":{"name":"道源","enabled":true}}',
    );
  });

  it('rejects unknown versions and invalid migrated data', () => {
    expect(codec.safeDecode({ schemaVersion: 3, data: { name: '道源', enabled: true } }).success).toBe(false);
    expect(codec.safeDecode({ schemaVersion: 1, name: 1 }).success).toBe(false);
  });

  it('returns a safe failure for malformed JSON', () => {
    expect(codec.safeDecodeJson('{').success).toBe(false);
  });

  it('prevents future envelopes from falling through a legacy object schema', () => {
    const legacy = createUnversionedLegacySchema(z.object({ name: z.string() }));
    expect(legacy.safeParse({ name: 'legacy' }).success).toBe(true);
    expect(legacy.safeParse({ schemaVersion: 99, name: 'future' }).success).toBe(false);
  });

  it('normalizes raw legacy storage scalars without weakening future Envelope rejection', () => {
    const storageCodec = createVersionedEnvelopeCodec({
      schemaVersion: 1,
      dataSchema: z.string().min(1),
      persistedSchema: z.union([
        z.string().min(1).transform((data) => ({ schemaVersion: 0 as const, data })),
        createEnvelopeSchema(1, z.string().min(1)),
      ]),
      migrate: (persisted) => persisted.data,
    });

    expect(storageCodec.decodeJsonOrLegacyScalar('legacy').data).toBe('legacy');
    expect(storageCodec.safeDecodeJsonOrLegacyScalar('legacy').success).toBe(true);
    expect(storageCodec.decodeJsonOrLegacyScalar(storageCodec.encodeJson('current')).data).toBe('current');
    expect(storageCodec.safeDecodeJsonOrLegacyScalar(JSON.stringify({
      schemaVersion: 2,
      data: 'future',
    })).success).toBe(false);
  });
});

// Down-level fixture lineage: v1 holds a name, v2 adds tags, v3 adds an optional note.
const downlevelDataSchemaV1 = z.strictObject({ name: z.string() });
const downlevelDataSchemaV2 = z.strictObject({ name: z.string(), tags: z.array(z.string()) });
const downlevelDataSchemaV3 = downlevelDataSchemaV2.extend({ note: z.string().optional() });
const downlevelEnvelopeSchemaV1 = createEnvelopeSchema(1, downlevelDataSchemaV1);
const downlevelEnvelopeSchemaV2 = createEnvelopeSchema(2, downlevelDataSchemaV2);
const downlevelCodec = createVersionedEnvelopeCodec({
  schemaVersion: 3,
  dataSchema: downlevelDataSchemaV3,
  persistedSchema: z.discriminatedUnion('schemaVersion', [
    downlevelEnvelopeSchemaV1,
    downlevelEnvelopeSchemaV2,
    createEnvelopeSchema(3, downlevelDataSchemaV3),
  ]),
  migrate: (persisted): z.output<typeof downlevelDataSchemaV3> => persisted.schemaVersion === 1
    ? { ...persisted.data, tags: [] }
    : persisted.data,
  downlevel: [
    { schemaVersion: 1, envelopeSchema: downlevelEnvelopeSchemaV1, lower: ({ name }) => ({ name }) },
    { schemaVersion: 2, envelopeSchema: downlevelEnvelopeSchemaV2, lower: (data) => data },
  ],
});

describe('versioned envelope down-level emission', () => {
  it('emits the lowest registered version that represents the data exactly', () => {
    expect(downlevelCodec.encode({ name: '道源', tags: [] })).toEqual({
      schemaVersion: 1,
      data: { name: '道源' },
    });
    expect(downlevelCodec.encodeJson({ name: '道源', tags: [] }))
      .toBe('{"schemaVersion":1,"data":{"name":"道源"}}');
    // V1 validates without the tags but reads back without them: an approximation.
    expect(downlevelCodec.encode({ name: '道源', tags: ['a'] })).toEqual({
      schemaVersion: 2,
      data: { name: '道源', tags: ['a'] },
    });
    // Strict v2 rejects the note, and v1 cannot read it back.
    expect(downlevelCodec.encode({ name: '道源', tags: [], note: 'n' })).toEqual({
      schemaVersion: 3,
      data: { name: '道源', tags: [], note: 'n' },
    });
    expect(() => downlevelCodec.encode({ name: 1, tags: [] } as never)).toThrow(z.ZodError);
    expectTypeOf<ReturnType<typeof downlevelCodec.encode>['schemaVersion']>()
      .toEqualTypeOf<1 | 2 | 3>();
    expectTypeOf<ReturnType<typeof codec.encode>>()
      .toEqualTypeOf<SchemaEnvelope<2, { name: string; enabled: boolean }>>();
  });

  it('every emitted version reads back to the data it was given', () => {
    for (const data of [
      { name: 'a', tags: [] },
      { name: 'b', tags: ['x', 'y'] },
      { name: 'c', tags: ['x'], note: '' },
    ]) {
      expect(downlevelCodec.decode(downlevelCodec.encode(data)).data).toEqual(data);
    }
  });

  it('encodes at an exact registered version without re-choosing', () => {
    const data = { name: '道源', tags: [] };
    expect(downlevelCodec.encodeAt(2, data)).toEqual({ schemaVersion: 2, data });
    expect(downlevelCodec.encodeAt(3, data)).toEqual({ schemaVersion: 3, data });
    expect(downlevelCodec.encodeAt(1, data)).toEqual(downlevelCodec.encode(data));
    expect(() => downlevelCodec.encodeAt(1, { name: '道源', tags: ['a'] })).toThrow(TypeError);
    expect(() => downlevelCodec.encodeAt(4 as never, data)).toThrow(TypeError);
  });

  it('compares typed bytes by content after the read-back', () => {
    const bytesSchema = z.custom<Uint8Array>((value) => value instanceof Uint8Array);
    const envelopeSchemaV1 = createEnvelopeSchema(1, z.strictObject({ bytes: bytesSchema }));
    const bytesCodec = createVersionedEnvelopeCodec({
      schemaVersion: 2,
      dataSchema: z.strictObject({ bytes: bytesSchema }),
      persistedSchema: z.discriminatedUnion('schemaVersion', [
        envelopeSchemaV1,
        createEnvelopeSchema(2, z.strictObject({ bytes: bytesSchema })),
      ]),
      // A lossy historical reader: v1 bytes lose their first byte.
      migrate: (persisted) => persisted.schemaVersion === 1
        ? { bytes: persisted.data.bytes.subarray(1) }
        : persisted.data,
      downlevel: [{ schemaVersion: 1, envelopeSchema: envelopeSchemaV1, lower: (data) => data }],
    });
    expect(bytesCodec.encode({ bytes: new Uint8Array([1, 2]) }).schemaVersion).toBe(2);
    expect(bytesCodec.encode({ bytes: new Uint8Array() }).schemaVersion).toBe(1);
  });

  it('rejects registrations that do not ascend below the current version', () => {
    for (const downlevel of [
      [{ schemaVersion: 3, envelopeSchema: downlevelEnvelopeSchemaV1, lower: () => ({}) }],
      [
        { schemaVersion: 2, envelopeSchema: downlevelEnvelopeSchemaV2, lower: () => ({}) },
        { schemaVersion: 1, envelopeSchema: downlevelEnvelopeSchemaV1, lower: () => ({}) },
      ],
    ]) {
      expect(() => createVersionedEnvelopeCodec({
        schemaVersion: 3,
        dataSchema: downlevelDataSchemaV3,
        persistedSchema: createEnvelopeSchema(3, downlevelDataSchemaV3),
        migrate: (persisted) => persisted.data,
        downlevel: downlevel as never,
      })).toThrow(TypeError);
    }
  });

  it('selects root-versioned wires against a caller-defined reference', () => {
    const wireSchemaV1 = z.strictObject({ schemaVersion: z.literal(1), name: z.string() });
    const readBack = (wire: unknown) => {
      const parsed = wireSchemaV1.safeParse(wire);
      return parsed.success
        ? { success: true as const, data: { name: parsed.data.name.trim() } }
        : { success: false as const };
    };
    const downlevel = [{ schemaVersion: 1, schema: wireSchemaV1, lower: (value: { name: string }) => ({ schemaVersion: 1, ...value }) }];
    expect(lowestRepresentableDownlevel(downlevel, { name: 'a ' }, readBack)).toEqual({ success: false });
    // The current wire itself normalizes, so the reference is what it reads back as.
    expect(lowestRepresentableDownlevel(downlevel, { name: 'a ' }, readBack, { name: 'a' }))
      .toEqual({ success: true, data: { schemaVersion: 1, name: 'a ' } });
  });
});

