/**
 * Test reference for the persisted applause account-day Redis state. The
 * runtime codec is `account-day-state.lua`, included into the Redis scripts;
 * this mirror documents the shipped lineage and seeds provider contract tests.
 */
import { z } from 'zod';
import { createVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import {
  APPLAUSE_ACCOUNT_DAY_MAX_CHARACTER_ENTRIES,
  APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
} from '@daoyuan/catalog/applause/domain';

export {
  APPLAUSE_ACCOUNT_DAY_MAX_CHARACTER_ENTRIES,
  APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
} from '@daoyuan/catalog/applause/domain';

const safeNonNegativeIntegerSchema = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const accountAppliedDeltaSchema = safeNonNegativeIntegerSchema.max(
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
);
const characterAppliedDeltaSchema = z.number().int().min(1).max(
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
);
const characterIdSchema = z.string().regex(/^[1-9]\d*$/u).refine(
  (value) => Number.isSafeInteger(Number(value)),
  { message: 'Character id must be a canonical safe integer' },
);

export const legacyAccountDayStateSchema = z.tuple([
  z.literal(1),
  safeNonNegativeIntegerSchema,
  accountAppliedDeltaSchema,
]);

const accountDayStateDataSchema = z.object({
  dayBucket: safeNonNegativeIntegerSchema,
  accountAppliedDelta: accountAppliedDeltaSchema,
  characterAppliedDeltas: z.record(characterIdSchema, characterAppliedDeltaSchema),
}).superRefine((data, context) => {
  const characterAppliedDeltas = Object.values(data.characterAppliedDeltas);
  if (characterAppliedDeltas.length > APPLAUSE_ACCOUNT_DAY_MAX_CHARACTER_ENTRIES) {
    context.addIssue({
      code: 'custom',
      path: ['data', 'characterAppliedDeltas'],
      message: 'Too many character quota entries',
    });
  }
  const characterTotal = characterAppliedDeltas.reduce((sum, value) => sum + value, 0);
  if (characterTotal > data.accountAppliedDelta) {
    context.addIssue({
      code: 'custom',
      path: ['data', 'characterAppliedDeltas'],
      message: 'Character quota total cannot exceed the account total',
    });
  }
});

const accountDayStateCodec = createVersionedEnvelopeCodec({
  schemaVersion: APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION,
  dataSchema: accountDayStateDataSchema,
  persistedSchema: z.union([
    legacyAccountDayStateSchema,
    z.object({
      schemaVersion: z.literal(APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION),
      data: accountDayStateDataSchema,
    }),
  ]),
  migrate: (persisted) => Array.isArray(persisted)
    ? {
        dayBucket: persisted[1],
        accountAppliedDelta: persisted[2],
        characterAppliedDeltas: {},
      }
    : persisted.data,
});

export const accountDayStateSchema = accountDayStateCodec.currentSchema;

const persistedAccountDayStateHeaderSchema = z.union([
  z.tuple([z.literal(1), safeNonNegativeIntegerSchema, z.unknown()]),
  z.object({
    schemaVersion: z.literal(APPLAUSE_ACCOUNT_DAY_SCHEMA_VERSION),
    data: z.object({ dayBucket: safeNonNegativeIntegerSchema }),
  }),
]);

export type AccountDayState = z.infer<typeof accountDayStateSchema>;

export function createAccountDayState(
  dayBucket: number,
  accountAppliedDelta = 0,
  characterAppliedDeltas: Readonly<Record<string, number>> = {},
): AccountDayState {
  return accountDayStateCodec.encode({
    dayBucket,
    accountAppliedDelta,
    characterAppliedDeltas,
  });
}

/**
 * Normalizes every persisted representation into the current envelope.
 *
 * Reads stay side-effect free. The Redis write script persists the returned
 * representation only after the whole applause transaction is admitted, which
 * makes migration lazy and preserves the existing atomic commit boundary.
 */
export function migrateAccountDayState(
  value: unknown,
  currentDayBucket: number,
): AccountDayState {
  safeNonNegativeIntegerSchema.parse(currentDayBucket);
  const header = persistedAccountDayStateHeaderSchema.parse(value);
  const storedDayBucket = Array.isArray(header) ? header[1] : header.data.dayBucket;
  z.number().max(currentDayBucket).parse(storedDayBucket);
  if (storedDayBucket < currentDayBucket) return createAccountDayState(currentDayBucket);

  return accountDayStateCodec.decode(value);
}
