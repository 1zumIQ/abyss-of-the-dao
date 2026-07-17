import { createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION = 2 as const;
export const APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION = 2 as const;
export const LEGACY_APPLAUSE_SOURCE_LIMITER_STATE_LENGTH = 17;

const safeNonNegativeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const globalLimiterDataSchema = z.object({
  bucket: safeNonNegativeIntegerSchema,
  writes: safeNonNegativeIntegerSchema,
  deltas: safeNonNegativeIntegerSchema,
});

export const globalLimiterStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION,
  dataSchema: globalLimiterDataSchema,
  persistedSchema: z.union([
    z.tuple([
      safeNonNegativeIntegerSchema,
      safeNonNegativeIntegerSchema,
      safeNonNegativeIntegerSchema,
    ]),
    z.object({
      schemaVersion: z.literal(APPLAUSE_GLOBAL_LIMITER_SCHEMA_VERSION),
      data: globalLimiterDataSchema,
    }),
  ]),
  migrate: (persisted) => Array.isArray(persisted)
    ? { bucket: persisted[0], writes: persisted[1], deltas: persisted[2] }
    : persisted.data,
});

const slidingWindowSchema = z.object({
  currentBucket: safeNonNegativeIntegerSchema,
  currentValue: safeNonNegativeIntegerSchema,
  previousBucket: safeNonNegativeIntegerSchema,
  previousValue: safeNonNegativeIntegerSchema,
});
const sourceLimiterDataSchema = z.object({
  write10s: slidingWindowSchema,
  delta10s: slidingWindowSchema,
  delta10m: slidingWindowSchema,
  delta24h: slidingWindowSchema,
});
const legacySourceLimiterStateSchema = z.array(safeNonNegativeIntegerSchema)
  .length(LEGACY_APPLAUSE_SOURCE_LIMITER_STATE_LENGTH)
  .refine((state) => state[0] === 1, { message: 'Unsupported legacy source limiter version' });

function windowFromLegacy(state: readonly number[], offset: number) {
  return {
    currentBucket: state[offset]!,
    currentValue: state[offset + 1]!,
    previousBucket: state[offset + 2]!,
    previousValue: state[offset + 3]!,
  };
}

export const sourceLimiterStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION,
  dataSchema: sourceLimiterDataSchema,
  persistedSchema: z.union([
    legacySourceLimiterStateSchema,
    z.object({
      schemaVersion: z.literal(APPLAUSE_SOURCE_LIMITER_SCHEMA_VERSION),
      data: sourceLimiterDataSchema,
    }),
  ]),
  migrate: (persisted) => Array.isArray(persisted)
    ? {
        write10s: windowFromLegacy(persisted, 1),
        delta10s: windowFromLegacy(persisted, 5),
        delta10m: windowFromLegacy(persisted, 9),
        delta24h: windowFromLegacy(persisted, 13),
      }
    : persisted.data,
});

export type ApplauseGlobalLimiterState = z.infer<typeof globalLimiterStateCodec.currentSchema>;
export type ApplauseSourceLimiterState = z.infer<typeof sourceLimiterStateCodec.currentSchema>;
