import { createEnvelopeSchema } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_MAX_BATCH_DELTA,
} from '@daoyuan/catalog/applause/domain';
import {
  APPLAUSE_QUOTA_READ_FAILURE,
  APPLAUSE_QUOTA_READ_OK,
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  APPLAUSE_WRITE_APPLIED,
  APPLAUSE_WRITE_FAILURE,
  APPLAUSE_WRITE_GLOBAL_DENIED,
  APPLAUSE_WRITE_QUOTA_DENIED,
  APPLAUSE_WRITE_SOURCE_DENIED,
} from './contracts';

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
  delta: z.number().int().min(1).max(100),
});

const writeCommandDataSchema = z.object({
  limits: z.object({
    write10s: safePositiveIntegerSchema,
    delta10s: safePositiveIntegerSchema,
    delta10m: safePositiveIntegerSchema,
    delta24h: safePositiveIntegerSchema,
  }),
  periods: periodSchema,
  increments: z.array(incrementSchema).min(1).max(50),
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

export const applauseScriptQuotaSchema = z.object({
  appliedDelta: z.number().int().min(0).max(APPLAUSE_DAILY_QUOTA_MAX_APPLIED),
  characters: z.array(z.object({
    characterId: safePositiveIntegerSchema,
    appliedDelta: z.number().int().min(0).max(APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED),
  })).max(50),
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
  z.object({ kind: z.literal('source-rate-limited'), retryAfterMs: safePositiveIntegerSchema }),
  z.object({ kind: z.literal('global-rate-limited'), retryAfterMs: safePositiveIntegerSchema }),
  z.object({ kind: z.literal('quota-rate-limited'), quota: applauseScriptQuotaSchema }),
  z.object({
    kind: z.literal('applied'),
    quota: applauseScriptQuotaSchema,
    applied: z.array(z.object({ characterId: safePositiveIntegerSchema, counts: countsSchema })).min(1).max(50),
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
export const applauseQuotaCommandSchema = createEnvelopeSchema(
  APPLAUSE_REDIS_SCRIPT_SCHEMA_VERSION,
  quotaCommandDataSchema,
);
export const applauseWriteResultSchema = createEnvelopeSchema(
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

const legacyCountsValuesSchema = z.tuple([
  safeNonNegativeIntegerSchema,
  safeNonNegativeIntegerSchema,
  safeNonNegativeIntegerSchema,
  safeNonNegativeIntegerSchema,
  safeNonNegativeIntegerSchema,
]).transform(([day, week, month, year, total]) => ({ day, week, month, year, total }));

function legacyQuotaValuesSchema(characterIds: readonly number[]) {
  return z.tuple([
    z.number().int().min(0).max(APPLAUSE_DAILY_QUOTA_MAX_APPLIED),
    safePositiveIntegerSchema,
    safePositiveIntegerSchema,
  ])
    .rest(z.number().int().min(0).max(APPLAUSE_CHARACTER_DAILY_QUOTA_MAX_APPLIED))
    .refine(
      (values) => values.length === 3 + characterIds.length,
      'legacy quota result has an invalid length',
    )
    .transform(([appliedDelta, redisNowMs, resetAtMs, ...characterValues]) => ({
      appliedDelta,
      redisNowMs,
      resetAtMs,
      characters: characterIds.map((characterId, index) => ({
        characterId,
        appliedDelta: characterValues[index] ?? Number.NaN,
      })),
    }))
    .pipe(applauseScriptQuotaSchema);
}

function parseJsonResult(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  try {
    return JSON.parse(value) as unknown;
  } catch {
    return value;
  }
}

function addLegacyIssue(context: z.RefinementCtx, message: string): typeof z.NEVER {
  context.addIssue({ code: 'custom', message });
  return z.NEVER;
}

function legacyQuotaResultSchema(characterIds: readonly number[]) {
  const quotaValuesSchema = legacyQuotaValuesSchema(characterIds);
  return z.union([
    z.tuple([z.literal(APPLAUSE_QUOTA_READ_FAILURE)])
      .transform(() => ({ kind: 'failure' as const })),
    z.tuple([z.literal(APPLAUSE_QUOTA_READ_OK)])
      .rest(z.unknown())
      .transform((values, context) => {
        const quota = quotaValuesSchema.safeParse(values.slice(1));
        if (!quota.success) return addLegacyIssue(context, 'invalid legacy quota result');
        return { kind: 'ok' as const, quota: quota.data };
      }),
  ]);
}

function legacyWriteResultSchema(characterIds: readonly number[]) {
  const quotaValuesSchema = legacyQuotaValuesSchema(characterIds);
  const quotaEnd = 4 + characterIds.length;
  return z.union([
    z.tuple([z.literal(APPLAUSE_WRITE_FAILURE)])
      .transform(() => ({ kind: 'failure' as const })),
    z.tuple([z.literal(APPLAUSE_WRITE_SOURCE_DENIED), safePositiveIntegerSchema])
      .transform(([, retryAfterMs]) => ({ kind: 'source-rate-limited' as const, retryAfterMs })),
    z.tuple([z.literal(APPLAUSE_WRITE_GLOBAL_DENIED), safePositiveIntegerSchema])
      .transform(([, retryAfterMs]) => ({ kind: 'global-rate-limited' as const, retryAfterMs })),
    z.tuple([z.literal(APPLAUSE_WRITE_QUOTA_DENIED)])
      .rest(z.unknown())
      .transform((values, context) => {
        const quota = quotaValuesSchema.safeParse(values.slice(1));
        if (!quota.success) return addLegacyIssue(context, 'invalid legacy quota denial');
        return { kind: 'quota-rate-limited' as const, quota: quota.data };
      }),
    z.tuple([z.literal(APPLAUSE_WRITE_APPLIED)])
      .rest(z.unknown())
      .transform((values, context) => {
        if (values.length !== quotaEnd + characterIds.length * 5) {
          return addLegacyIssue(context, 'invalid legacy applied result length');
        }
        const quota = quotaValuesSchema.safeParse(values.slice(1, quotaEnd));
        if (!quota.success) return addLegacyIssue(context, 'invalid legacy applied quota');

        const applied = characterIds.map((characterId, index) => {
          const counts = legacyCountsValuesSchema.safeParse(
            values.slice(quotaEnd + index * 5, quotaEnd + (index + 1) * 5),
          );
          return counts.success ? { characterId, counts: counts.data } : null;
        });
        if (applied.some((item) => item === null)) {
          return addLegacyIssue(context, 'invalid legacy applied counts');
        }
        return {
          kind: 'applied' as const,
          quota: quota.data,
          applied: applied.filter((item): item is NonNullable<typeof item> => item !== null),
        };
      }),
  ]);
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
  return z.union([
    applauseQuotaResultSchema.transform((envelope) => envelope.data),
    legacyQuotaResultSchema(characterIds),
  ]).superRefine((result, context) => {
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
  return z.union([
    applauseWriteResultSchema.transform((envelope) => envelope.data),
    legacyWriteResultSchema(characterIds),
  ]).superRefine((result, context) => {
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
