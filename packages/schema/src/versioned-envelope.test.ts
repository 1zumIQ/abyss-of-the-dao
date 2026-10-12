import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import {
  createCurrentVersionedEnvelopeCodec,
  createEnvelopeSchema,
  createUnversionedLegacySchema,
  createVersionedEnvelopeCodec,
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
