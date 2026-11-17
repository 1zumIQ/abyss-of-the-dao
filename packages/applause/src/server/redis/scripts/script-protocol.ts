import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_MAX_BATCH_CHARACTERS,
  APPLAUSE_MAX_BATCH_DELTA,
} from '@daoyuan/applause/domain';
import { APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION } from './contracts';

const safePositiveIntegerSchema = z.number().int().safe().positive();
const safeNonNegativeIntegerSchema = z.number().int().safe().nonnegative();
const periodSchema = z.object({
  day: z.string().regex(/^\d{4}-\d{2}-\d{2}$/u),
  week: z.string().regex(/^\d{4}-W\d{2}$/u),
  month: z.string().regex(/^\d{4}-\d{2}$/u),
  year: z.string().regex(/^\d{4}$/u),
});

const incrementSchema = z.object({
  characterId: safePositiveIntegerSchema,
  delta: z.number().int().min(1).max(APPLAUSE_MAX_BATCH_DELTA),
});

const writeCommandDataSchema = z.object({
  periods: periodSchema,
  increments: z.array(incrementSchema).min(1).max(APPLAUSE_MAX_BATCH_CHARACTERS),
}).superRefine(({ increments }, context) => {
  const seen = new Set<number>();
  let total = 0;
  for (const increment of increments) {
    if (seen.has(increment.characterId)) {
      context.addIssue({ code: 'custom', message: 'characterId must be unique', path: ['increments'] });
    }
    seen.add(increment.characterId);
    total += increment.delta;
  }
  if (total > APPLAUSE_MAX_BATCH_DELTA) {
    context.addIssue({ code: 'custom', message: 'batch delta exceeds the maximum', path: ['increments'] });
  }
});

const quotaCommandDataSchema = z.object({ characterId: safePositiveIntegerSchema.optional() });
const countsSchema = z.object({
  day: safeNonNegativeIntegerSchema,
  week: safeNonNegativeIntegerSchema,
  month: safeNonNegativeIntegerSchema,
  year: safeNonNegativeIntegerSchema,
  total: safeNonNegativeIntegerSchema,
});

const applauseScriptQuotaSchema = z.object({
  appliedDelta: z.number().int().min(0).max(APPLAUSE_DAILY_QUOTA_MAX_APPLIED),
  characters: z.array(z.object({
    characterId: safePositiveIntegerSchema,
    appliedDelta: z.number().int().min(0).max(APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED),
  })).max(APPLAUSE_MAX_BATCH_CHARACTERS).default([]),
  redisNowMs: safePositiveIntegerSchema,
  resetAtMs: safePositiveIntegerSchema,
}).superRefine(({ redisNowMs, resetAtMs }, context) => {
  if (
    resetAtMs <= redisNowMs
    || resetAtMs - redisNowMs > APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS * 1000
  ) {
    context.addIssue({ code: 'custom', message: 'invalid quota reset window', path: ['resetAtMs'] });
  }
});

const writeResultDataSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('failure') }),
  z.object({ kind: z.literal('global-rate-limited'), retryAfterMs: safePositiveIntegerSchema }),
  z.object({ kind: z.literal('quota-rate-limited'), quota: applauseScriptQuotaSchema }),
  z.object({
    kind: z.literal('applied'),
    quota: applauseScriptQuotaSchema,
    applied: z.array(z.object({ characterId: safePositiveIntegerSchema, counts: countsSchema }))
      .min(1)
      .max(APPLAUSE_MAX_BATCH_CHARACTERS),
  }),
]);
const quotaResultDataSchema = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('failure') }),
  z.object({ kind: z.literal('ok'), quota: applauseScriptQuotaSchema }),
]);

export const applauseWriteCommandSchema = createEnvelopeSchema(
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  writeCommandDataSchema,
);
const applauseQuotaCommandSchema = createEnvelopeSchema(
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  quotaCommandDataSchema,
);
const applauseWriteResultSchema = createEnvelopeSchema(
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  writeResultDataSchema,
);
export const applauseQuotaResultSchema = createEnvelopeSchema(
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  quotaResultDataSchema,
);

export type ApplauseWriteCommandData = z.infer<typeof writeCommandDataSchema>;
export type ApplauseWriteResultData = z.infer<typeof writeResultDataSchema>;
export type ApplauseQuotaResultData = z.infer<typeof quotaResultDataSchema>;

function parseJsonResult(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function hasExpectedCharacterIds(
  actual: readonly { characterId: number }[],
  expected: readonly number[],
): boolean {
  return actual.length === expected.length
    && actual.every((item, index) => item.characterId === expected[index]);
}

export function decodeApplauseQuotaResult(
  value: unknown,
  characterIds: readonly number[] = [],
): ApplauseQuotaResultData {
  return applauseQuotaResultSchema.transform((envelope) => envelope.data).superRefine((result, context) => {
    if (
      result.kind === 'ok'
      && !hasExpectedCharacterIds(result.quota.characters, characterIds)
    ) {
      context.addIssue({ code: 'custom', message: 'quota characterIds do not match the command' });
    }
  }).parse(parseJsonResult(value));
}

export function decodeApplauseWriteResult(
  value: unknown,
  characterIds: readonly number[],
): ApplauseWriteResultData {
  return applauseWriteResultSchema.transform((envelope) => envelope.data).superRefine((result, context) => {
    if (
      (result.kind === 'quota-rate-limited' || result.kind === 'applied')
      && !hasExpectedCharacterIds(result.quota.characters, characterIds)
    ) {
      context.addIssue({ code: 'custom', message: 'quota characterIds do not match the command' });
    }
    if (
      result.kind === 'applied'
      && !hasExpectedCharacterIds(result.applied, characterIds)
    ) {
      context.addIssue({ code: 'custom', message: 'applied characterIds do not match the command' });
    }
  }).parse(parseJsonResult(value));
}

export function encodeApplauseWriteCommand(data: ApplauseWriteCommandData): string {
  return JSON.stringify(applauseWriteCommandSchema.parse({
    schemaVersion: APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
    data,
  }));
}

export function encodeApplauseQuotaCommand(characterId?: number): string {
  return JSON.stringify(applauseQuotaCommandSchema.parse({
    schemaVersion: APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
    data: characterId === undefined ? {} : { characterId },
  }));
}
