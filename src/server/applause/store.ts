import 'server-only';

import type { Redis } from '@upstash/redis';
import type { ApplauseCounts, ApplauseIncrement, ApplausePeriods } from '../../applause/contracts';
import type { ApplauseEnvironment } from './config';
import { BoundedExpiryCache } from './expiry-cache';
import {
  getApplauseCountFields,
  getApplauseCountsKey,
  getApplauseWeekField,
  getApplauseWriteKeys,
} from './storage-keys';
import {
  APPLAUSE_WRITE_APPLIED,
  APPLAUSE_WRITE_FAILURE,
  APPLAUSE_WRITE_GLOBAL_DENIED,
  APPLAUSE_WRITE_SCRIPT,
  APPLAUSE_WRITE_SOURCE_DENIED,
} from './write-script';

const KNOWN_SOURCE_LIMITS = {
  write10s: 24,
  delta10s: 300,
  delta10m: 3_000,
  delta24h: 20_000,
} as const;

const UNKNOWN_SOURCE_LIMITS = {
  write10s: 12,
  delta10s: 200,
  delta10m: 1_000,
  delta24h: 5_000,
} as const;

type ApplauseRedis = Pick<Redis, 'hmget' | 'eval'>;

export class ApplauseStorageError extends Error {
  constructor() {
    super('Applause storage operation failed');
    this.name = 'ApplauseStorageError';
  }
}

function diagnosticErrorDetails(error: unknown): {
  errorName: string;
  errorMessage: string;
  causeName?: string;
  causeMessage?: string;
} {
  if (!(error instanceof Error)) {
    return { errorName: 'NonError', errorMessage: 'Non-Error rejection' };
  }
  const cause = error.cause;
  return {
    errorName: error.name || 'Error',
    errorMessage: error.message,
    ...(cause instanceof Error
      ? {
          causeName: cause.name || 'Error',
          causeMessage: cause.message,
        }
      : {}),
  };
}

function diagnosticResultDetails(result: unknown): {
  resultType: string;
  resultLength?: number;
  resultMarker?: string;
  resultValueTypes?: string[];
} {
  if (!Array.isArray(result)) {
    return { resultType: result === null ? 'null' : typeof result };
  }
  const marker = result[0];
  return {
    resultType: 'array',
    resultLength: result.length,
    resultMarker: marker === APPLAUSE_WRITE_APPLIED
      ? 'APPLIED'
      : marker === APPLAUSE_WRITE_FAILURE
        ? 'PRECHECK_FAILED'
        : marker === APPLAUSE_WRITE_SOURCE_DENIED
          ? 'SOURCE_DENIED'
          : marker === APPLAUSE_WRITE_GLOBAL_DENIED
            ? 'GLOBAL_DENIED'
            : typeof marker,
    resultValueTypes: [...new Set(result.map((value) => (
      value === null ? 'null' : typeof value
    )))],
  };
}

function parseStoredCount(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) return value;
    throw new ApplauseStorageError();
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value)) {
    throw new ApplauseStorageError();
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) throw new ApplauseStorageError();
  return parsed;
}

function countsFromValues(values: readonly unknown[]): ApplauseCounts {
  if (values.length !== 5) throw new ApplauseStorageError();
  return {
    day: parseStoredCount(values[0]),
    week: parseStoredCount(values[1]),
    month: parseStoredCount(values[2]),
    year: parseStoredCount(values[3]),
    total: parseStoredCount(values[4]),
  };
}

function valuesForFields(
  result: Record<string, unknown> | null,
  fields: readonly string[],
): unknown[] {
  return fields.map((field) => result?.[field] ?? null);
}

export type AppliedCounts = ApplauseIncrement & { counts: ApplauseCounts };

export type ApplauseApplyResult =
  | { kind: 'applied'; applied: AppliedCounts[] }
  | { kind: 'source-rate-limited'; resetAt: number }
  | { kind: 'global-rate-limited' };

export type ApplauseWriteContext = {
  sourceIdentifier: string;
  sourceUnknown: boolean;
  nowMs: number;
};

export interface ApplauseRepository {
  readWeeks(characterIds: readonly number[], weekId: string): Promise<Map<number, number>>;
  readCharacter(characterId: number, periods: ApplausePeriods): Promise<ApplauseCounts>;
  apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult>;
}

export class UpstashApplauseRepository implements ApplauseRepository {
  private globalDeniedUntil = 0;

  constructor(
    private readonly redis: ApplauseRedis,
    private readonly environment: ApplauseEnvironment,
    private readonly sourceDenials = new BoundedExpiryCache(),
  ) {}

  async readWeeks(characterIds: readonly number[], weekId: string): Promise<Map<number, number>> {
    try {
      const fields = characterIds.map((characterId) => getApplauseWeekField(characterId, weekId));
      const result = fields.length === 0
        ? null
        : await this.redis.hmget<Record<string, unknown>>(
          getApplauseCountsKey(this.environment),
          ...fields,
        );
      const weeks = new Map<number, number>();
      for (let index = 0; index < characterIds.length; index += 1) {
        weeks.set(characterIds[index], parseStoredCount(result?.[fields[index]] ?? null));
      }
      return weeks;
    } catch (error) {
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }

  async readCharacter(characterId: number, periods: ApplausePeriods): Promise<ApplauseCounts> {
    try {
      const fields = getApplauseCountFields(characterId, periods);
      const result = await this.redis.hmget<Record<string, unknown>>(
        getApplauseCountsKey(this.environment),
        ...fields,
      );
      return countsFromValues(valuesForFields(result, fields));
    } catch (error) {
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }

  async apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult> {
    if (this.globalDeniedUntil > context.nowMs) {
      return { kind: 'global-rate-limited' };
    }
    const cachedResetAt = this.sourceDenials.get(context.sourceIdentifier, context.nowMs);
    if (cachedResetAt !== undefined) {
      return { kind: 'source-rate-limited', resetAt: cachedResetAt };
    }
    const limits = context.sourceUnknown ? UNKNOWN_SOURCE_LIMITS : KNOWN_SOURCE_LIMITS;
    const args = [
      String(context.nowMs),
      String(limits.write10s),
      String(limits.delta10s),
      String(limits.delta10m),
      String(limits.delta24h),
      periods.day,
      periods.week,
      periods.month,
      periods.year,
      ...increments.flatMap(({ characterId, delta }) => [String(characterId), String(delta)]),
    ];
    let result: unknown;
    try {
      result = await this.redis.eval<string[], unknown>(
        APPLAUSE_WRITE_SCRIPT,
        getApplauseWriteKeys(this.environment, context.sourceIdentifier),
        args,
      );
      if (!Array.isArray(result)) throw new ApplauseStorageError();
      if (
        result.length === 2
        && result[0] === APPLAUSE_WRITE_SOURCE_DENIED
        && Number.isSafeInteger(result[1])
        && (result[1] as number) > 0
      ) {
        this.sourceDenials.set(context.sourceIdentifier, result[1] as number, context.nowMs);
        return { kind: 'source-rate-limited', resetAt: result[1] as number };
      }
      if (
        result.length === 2
        && result[0] === APPLAUSE_WRITE_GLOBAL_DENIED
        && Number.isSafeInteger(result[1])
        && (result[1] as number) > context.nowMs
      ) {
        this.globalDeniedUntil = result[1] as number;
        return { kind: 'global-rate-limited' };
      }
      if (
        result[0] !== APPLAUSE_WRITE_APPLIED
        || result.length !== 1 + increments.length * 5
      ) {
        throw new ApplauseStorageError();
      }
      const appliedResult = result;
      return {
        kind: 'applied',
        applied: increments.map((increment, index) => ({
          ...increment,
          counts: countsFromValues(appliedResult.slice(1 + index * 5, 1 + (index + 1) * 5)),
        })),
      };
    } catch (error) {
      console.error(JSON.stringify({
        event: 'applause_store_failure',
        operation: 'apply',
        ...diagnosticErrorDetails(error),
        ...diagnosticResultDetails(result),
      }));
      if (error instanceof ApplauseStorageError) throw error;
      throw new ApplauseStorageError();
    }
  }
}
