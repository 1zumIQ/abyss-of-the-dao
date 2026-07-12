import 'server-only';

import type { Redis } from '@upstash/redis';
import {
  APPLAUSE_DAILY_QUOTA_MAX_APPLIED,
  APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriods,
} from '../../applause/contracts';
import { BoundedExpiryCache, BoundedExpiryMap } from './expiry-cache';
import { FailureCircuit } from './failure-circuit';
import {
  getApplauseCountFields,
  getApplauseQuotaKeyFor,
  getApplauseWeekField,
  getApplauseWriteKeysFor,
  type ApplauseStorageKeyspace,
} from './storage-keys';
import {
  APPLAUSE_QUOTA_READ_FAILURE,
  APPLAUSE_QUOTA_READ_OK,
} from './quota-script';
import {
  APPLAUSE_WRITE_APPLIED,
  APPLAUSE_WRITE_FAILURE,
  APPLAUSE_WRITE_FINGERPRINT_DENIED,
  APPLAUSE_WRITE_GLOBAL_DENIED,
  APPLAUSE_WRITE_SOURCE_DENIED,
} from './write-script';
import type { ApplauseScriptExecutor, ApplauseWriteExecutor } from './write-script-executor';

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

type ApplauseRedis = Pick<Redis, 'hmget' | 'pipeline'>;
type RunRedisOperation = <T>(operation: () => Promise<T>) => Promise<T>;

export class ApplauseStorageError extends Error {
  /**
   * Operational / transport failures trip the process circuit.
   * Deterministic script rejections (corrupt fields, bad args) keep Redis
   * healthy signals intact and must not open the circuit.
   */
  readonly opensCircuit: boolean;

  constructor(options: { opensCircuit?: boolean } = {}) {
    super('Applause storage operation failed');
    this.name = 'ApplauseStorageError';
    this.opensCircuit = options.opensCircuit ?? true;
  }
}

function parseStoredCount(value: unknown): number {
  if (value === null || value === undefined) return 0;
  if (typeof value === 'number') {
    if (Number.isSafeInteger(value) && value >= 0) return value;
    // Deterministic corrupt field — Redis answered; do not open the circuit.
    throw new ApplauseStorageError({ opensCircuit: false });
  }
  if (typeof value !== 'string' || !/^(?:0|[1-9]\d*)$/.test(value)) {
    throw new ApplauseStorageError({ opensCircuit: false });
  }
  const parsed = Number(value);
  if (!Number.isSafeInteger(parsed) || parsed < 0) {
    throw new ApplauseStorageError({ opensCircuit: false });
  }
  return parsed;
}

function countsFromValues(values: readonly unknown[]): ApplauseCounts {
  if (values.length !== 5) {
    // Unexpected local shape (not a Redis field payload) — treat as operational.
    throw new ApplauseStorageError();
  }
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

function parseQuotaSnapshot(values: readonly unknown[]): ApplauseQuotaSnapshot {
  if (
    values.length !== 3
    || !Number.isSafeInteger(values[0])
    || (values[0] as number) < 0
    || (values[0] as number) > APPLAUSE_DAILY_QUOTA_MAX_APPLIED
    || !Number.isSafeInteger(values[1])
    || (values[1] as number) <= 0
    || !Number.isSafeInteger(values[2])
    || (values[2] as number) <= (values[1] as number)
    || (values[2] as number) - (values[1] as number) > (
      APPLAUSE_DAILY_QUOTA_MAX_RESET_SECONDS * 1000
    )
  ) {
    throw new ApplauseStorageError();
  }
  return {
    appliedDelta: values[0] as number,
    redisNowMs: values[1] as number,
    resetAtMs: values[2] as number,
  };
}

type FingerprintDenial = ApplauseQuotaSnapshot & {
  capturedAtMono: number;
};

export type AppliedCounts = ApplauseIncrement & { counts: ApplauseCounts };

export type ApplauseWeeklyRankingPair = {
  current: Map<number, number>;
  /** Omitted when the historical command itself was unavailable or invalid. */
  previous?: Map<number, number>;
};

export type ApplauseQuotaSnapshot = {
  appliedDelta: number;
  redisNowMs: number;
  resetAtMs: number;
};

export type ApplauseApplyResult =
  | { kind: 'applied'; applied: AppliedCounts[]; quota: ApplauseQuotaSnapshot }
  | { kind: 'fingerprint-rate-limited'; quota: ApplauseQuotaSnapshot }
  | { kind: 'source-rate-limited'; retryAfterMs: number }
  | { kind: 'global-rate-limited'; retryAfterMs: number };

export type ApplauseWriteContext = {
  sourceIdentifier: string;
  sourceUnknown: boolean;
  /** Explicit in production; source fallback preserves internal test/tool callers. */
  fingerprintIdentifier?: string;
};

export interface ApplauseRepository {
  readWeeklyRankings(characterIds: readonly number[], weekId: string): Promise<Map<number, number>>;
  readWeeklyRankingPair(
    characterIds: readonly number[],
    currentWeekId: string,
    previousWeekId: string,
  ): Promise<ApplauseWeeklyRankingPair>;
  readRankings(
    characterIds: readonly number[],
    periods: ApplausePeriods,
  ): Promise<Map<number, ApplauseCounts>>;
  readQuota(fingerprintIdentifier: string): Promise<ApplauseQuotaSnapshot>;
  apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult>;
}

export class UpstashApplauseRepository implements ApplauseRepository {
  private globalDeniedUntilMono = 0;
  private readonly keyspace: ApplauseStorageKeyspace;
  private readonly sourceDenials: BoundedExpiryCache;
  private readonly fingerprintDenials: BoundedExpiryMap<FingerprintDenial>;
  private readonly failureCircuit: FailureCircuit;
  private readonly monotonicNow: () => number;
  private readonly runRedisOperation: RunRedisOperation;
  private readonly runRankingReadOperation: RunRedisOperation;
  private readonly writeExecutor: ApplauseWriteExecutor;
  private readonly quotaExecutor: ApplauseScriptExecutor;

  constructor(
    private readonly redis: ApplauseRedis,
    options: {
      keyspace: ApplauseStorageKeyspace;
      writeExecutor: ApplauseWriteExecutor;
      quotaExecutor: ApplauseScriptExecutor;
      sourceDenials?: BoundedExpiryCache;
      fingerprintDenials?: BoundedExpiryMap<FingerprintDenial>;
      failureCircuit?: FailureCircuit;
      monotonicNow?: () => number;
      runRedisOperation?: RunRedisOperation;
      runRankingReadOperation?: RunRedisOperation;
    },
  ) {
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.keyspace = options.keyspace;
    this.writeExecutor = options.writeExecutor;
    this.quotaExecutor = options.quotaExecutor;
    this.runRedisOperation = options.runRedisOperation ?? ((operation) => operation());
    this.runRankingReadOperation = options.runRankingReadOperation ?? this.runRedisOperation;
    this.sourceDenials = options.sourceDenials ?? new BoundedExpiryCache();
    this.fingerprintDenials = options.fingerprintDenials ?? new BoundedExpiryMap();
    this.failureCircuit = options.failureCircuit ?? new FailureCircuit({
      monotonicNow: this.monotonicNow,
    });
  }

  private async execute<T>(
    operation: () => Promise<T>,
    runRedisOperation = this.runRedisOperation,
  ): Promise<T> {
    const permit = this.failureCircuit.tryAcquire();
    if (!permit) throw new ApplauseStorageError();
    try {
      const result = await runRedisOperation(operation);
      this.failureCircuit.succeed(permit);
      return result;
    } catch (error) {
      const storageError = error instanceof ApplauseStorageError
        ? error
        : new ApplauseStorageError();
      if (storageError.opensCircuit) {
        this.failureCircuit.fail(permit);
      } else {
        // Redis completed a deterministic rejection — treat as healthy probe.
        this.failureCircuit.succeed(permit);
      }
      throw storageError;
    }
  }

  private weeklyCountsFromResult(
    characterIds: readonly number[],
    fields: readonly string[],
    result: unknown,
  ): Map<number, number> {
    if (result !== null && (typeof result !== 'object' || Array.isArray(result))) {
      throw new ApplauseStorageError();
    }
    const hash = result as Record<string, unknown> | null;
    const weeks = new Map<number, number>();
    for (let index = 0; index < characterIds.length; index += 1) {
      weeks.set(characterIds[index], parseStoredCount(hash?.[fields[index]] ?? null));
    }
    return weeks;
  }

  async readWeeklyRankings(
    characterIds: readonly number[],
    weekId: string,
  ): Promise<Map<number, number>> {
    return this.execute(async () => {
      const fields = characterIds.map((characterId) => getApplauseWeekField(characterId, weekId));
      const result = fields.length === 0
        ? null
        : await this.redis.hmget<Record<string, unknown>>(
          this.keyspace.counts,
          ...fields,
        );
      return this.weeklyCountsFromResult(characterIds, fields, result);
    }, this.runRankingReadOperation);
  }

  async readWeeklyRankingPair(
    characterIds: readonly number[],
    currentWeekId: string,
    previousWeekId: string,
  ): Promise<ApplauseWeeklyRankingPair> {
    return this.execute(async () => {
      if (characterIds.length === 0) {
        return { current: new Map(), previous: new Map() };
      }

      const currentFields = characterIds.map((characterId) => (
        getApplauseWeekField(characterId, currentWeekId)
      ));
      const previousFields = characterIds.map((characterId) => (
        getApplauseWeekField(characterId, previousWeekId)
      ));
      const responses = await this.redis.pipeline()
        .hmget<Record<string, unknown>>(this.keyspace.counts, ...currentFields)
        .hmget<Record<string, unknown>>(this.keyspace.counts, ...previousFields)
        .exec({ keepErrors: true });
      const [currentResponse, previousResponse] = responses;
      if (!currentResponse || !previousResponse) throw new ApplauseStorageError();
      if (currentResponse.error) throw new ApplauseStorageError({ opensCircuit: false });

      const current = this.weeklyCountsFromResult(
        characterIds,
        currentFields,
        currentResponse.result,
      );
      let previous: Map<number, number> | undefined;
      if (!previousResponse.error) {
        try {
          previous = this.weeklyCountsFromResult(
            characterIds,
            previousFields,
            previousResponse.result,
          );
        } catch {
          // Historical data is decorative: an invalid snapshot must not turn a
          // valid current-week ranking into a failed request or a current-week fallback.
          previous = undefined;
        }
      }
      return { current, ...(previous ? { previous } : {}) };
    }, this.runRankingReadOperation);
  }

  async readRankings(
    characterIds: readonly number[],
    periods: ApplausePeriods,
  ): Promise<Map<number, ApplauseCounts>> {
    return this.execute(async () => {
      const fields = characterIds.flatMap((characterId) => (
        getApplauseCountFields(characterId, periods)
      ));
      const result = fields.length === 0
        ? null
        : await this.redis.hmget<Record<string, unknown>>(
          this.keyspace.counts,
          ...fields,
        );
      const rankings = new Map<number, ApplauseCounts>();
      for (let index = 0; index < characterIds.length; index += 1) {
        const offset = index * 5;
        const characterFields = fields.slice(offset, offset + 5);
        rankings.set(
          characterIds[index],
          countsFromValues(valuesForFields(result, characterFields)),
        );
      }
      return rankings;
    }, this.runRankingReadOperation);
  }

  async readQuota(fingerprintIdentifier: string): Promise<ApplauseQuotaSnapshot> {
    return this.execute(async () => {
      const result = await this.quotaExecutor.execute(
        [getApplauseQuotaKeyFor(this.keyspace, fingerprintIdentifier)],
        [],
      );
      if (!Array.isArray(result)) throw new ApplauseStorageError();
      if (result.length === 1 && result[0] === APPLAUSE_QUOTA_READ_FAILURE) {
        throw new ApplauseStorageError({ opensCircuit: false });
      }
      if (result.length !== 4 || result[0] !== APPLAUSE_QUOTA_READ_OK) {
        throw new ApplauseStorageError();
      }
      return parseQuotaSnapshot(result.slice(1));
    });
  }

  async apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult> {
    const nowMono = this.monotonicNow();
    const fingerprintIdentifier = context.fingerprintIdentifier ?? context.sourceIdentifier;
    if (this.globalDeniedUntilMono > nowMono) {
      return {
        kind: 'global-rate-limited',
        retryAfterMs: Math.max(1, this.globalDeniedUntilMono - nowMono),
      };
    }
    const cachedFingerprintDenial = this.fingerprintDenials.get(
      fingerprintIdentifier,
      nowMono,
    );
    if (cachedFingerprintDenial) {
      const elapsed = Math.max(0, nowMono - cachedFingerprintDenial.capturedAtMono);
      return {
        kind: 'fingerprint-rate-limited',
        quota: {
          appliedDelta: cachedFingerprintDenial.appliedDelta,
          redisNowMs: Math.min(
            cachedFingerprintDenial.resetAtMs - 1,
            cachedFingerprintDenial.redisNowMs + elapsed,
          ),
          resetAtMs: cachedFingerprintDenial.resetAtMs,
        },
      };
    }
    const cachedExpiry = this.sourceDenials.get(context.sourceIdentifier, nowMono);
    if (cachedExpiry !== undefined) {
      return {
        kind: 'source-rate-limited',
        retryAfterMs: Math.max(1, cachedExpiry - nowMono),
      };
    }
    const limits = context.sourceUnknown ? UNKNOWN_SOURCE_LIMITS : KNOWN_SOURCE_LIMITS;
    const args = [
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
    return this.execute(async () => {
      const result = await this.writeExecutor.execute(
        getApplauseWriteKeysFor(
          this.keyspace,
          context.sourceIdentifier,
          fingerprintIdentifier,
        ),
        args,
      );
      if (!Array.isArray(result)) throw new ApplauseStorageError();
      if (
        result.length === 4
        && result[0] === APPLAUSE_WRITE_FINGERPRINT_DENIED
      ) {
        const quota = parseQuotaSnapshot(result.slice(1));
        if (quota.appliedDelta < APPLAUSE_DAILY_QUOTA_THRESHOLD) {
          throw new ApplauseStorageError();
        }
        const completedAtMono = this.monotonicNow();
        this.fingerprintDenials.set(
          fingerprintIdentifier,
          { ...quota, capturedAtMono: completedAtMono },
          completedAtMono + (quota.resetAtMs - quota.redisNowMs),
          completedAtMono,
        );
        return { kind: 'fingerprint-rate-limited', quota };
      }
      if (
        result.length === 2
        && result[0] === APPLAUSE_WRITE_SOURCE_DENIED
        && Number.isSafeInteger(result[1])
        && (result[1] as number) > 0
      ) {
        const retryAfterMs = result[1] as number;
        const completedAtMono = this.monotonicNow();
        this.sourceDenials.set(
          context.sourceIdentifier,
          completedAtMono + retryAfterMs,
          completedAtMono,
        );
        return { kind: 'source-rate-limited', retryAfterMs };
      }
      if (
        result.length === 2
        && result[0] === APPLAUSE_WRITE_GLOBAL_DENIED
        && Number.isSafeInteger(result[1])
        && (result[1] as number) > 0
      ) {
        const retryAfterMs = result[1] as number;
        this.globalDeniedUntilMono = this.monotonicNow() + retryAfterMs;
        return { kind: 'global-rate-limited', retryAfterMs };
      }
      if (result.length === 1 && result[0] === APPLAUSE_WRITE_FAILURE) {
        // Script-level deterministic rejection (corrupt counts, bad args, etc.).
        throw new ApplauseStorageError({ opensCircuit: false });
      }
      if (
        result[0] !== APPLAUSE_WRITE_APPLIED
        || result.length !== 4 + increments.length * 5
      ) {
        // Malformed EVAL payload is an operational failure.
        throw new ApplauseStorageError();
      }
      const appliedResult = result;
      const quota = parseQuotaSnapshot(appliedResult.slice(1, 4));
      const batchDelta = increments.reduce((sum, increment) => sum + increment.delta, 0);
      if (!Number.isSafeInteger(batchDelta) || batchDelta < 1 || quota.appliedDelta < batchDelta) {
        throw new ApplauseStorageError();
      }
      return {
        kind: 'applied',
        applied: increments.map((increment, index) => ({
          ...increment,
          counts: countsFromValues(appliedResult.slice(4 + index * 5, 4 + (index + 1) * 5)),
        })),
        quota,
      };
    });
  }
}
