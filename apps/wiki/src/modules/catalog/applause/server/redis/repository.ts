import 'server-only';

import { z } from 'zod';
import {
  APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
  APPLAUSE_DAILY_QUOTA_THRESHOLD,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriods,
} from '@daoyuan/catalog/applause/domain';
import type {
  RedisHashStore,
  RedisScriptExecutor,
  RedisScriptRunner,
} from '@/platform/redis/server';
import { BoundedExpiryCache } from '../expiry-cache';
import { FailureCircuit } from '../failure-circuit';
import type {
  ApplauseApplyResult,
  ApplauseQuotaSnapshot,
  ApplauseRepository,
  ApplauseWeeklyRankingPair,
  ApplauseWriteContext,
} from '@/modules/catalog/applause/application';
import {
  getApplauseCountFields,
  getApplauseQuotaKeyFor,
  getApplauseWeekField,
  getApplauseWriteKeysFor,
  type ApplauseStorageKeyspace,
} from './storage-keys';
import {
  APPLAUSE_QUOTA_SCRIPT,
} from './scripts/quota';
import {
  APPLAUSE_WRITE_SCRIPT,
} from './scripts/write';
import {
  decodeApplauseQuotaResult,
  decodeApplauseWriteResult,
  encodeApplauseQuotaCommand,
  encodeApplauseWriteCommand,
  type ApplauseWriteResultData,
} from './scripts/script-protocol';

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

const storedCountSchema = z.union([
  z.number(),
  z.string().regex(/^(?:0|[1-9]\d*)$/).transform(Number),
]).pipe(z.number().int().safe().nonnegative());
const redisHashResultSchema = z.record(z.string(), z.unknown()).nullable();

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
  const parsed = storedCountSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  // Deterministic corrupt field — Redis answered; do not open the circuit.
  throw new ApplauseStorageError({ opensCircuit: false });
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

export class RedisApplauseRepository implements ApplauseRepository {
  private globalDeniedUntilMono = 0;
  private readonly keyspace: ApplauseStorageKeyspace;
  private readonly sourceDenials: BoundedExpiryCache;
  private readonly failureCircuit: FailureCircuit;
  private readonly monotonicNow: () => number;
  private readonly writeExecutor: RedisScriptExecutor;
  private readonly quotaExecutor: RedisScriptExecutor;

  constructor(
    private readonly store: RedisHashStore & RedisScriptRunner,
    options: {
      keyspace: ApplauseStorageKeyspace;
      writeScript?: string;
      quotaScript?: string;
      sourceDenials?: BoundedExpiryCache;
      failureCircuit?: FailureCircuit;
      monotonicNow?: () => number;
    },
  ) {
    this.monotonicNow = options.monotonicNow ?? (() => performance.now());
    this.keyspace = options.keyspace;
    this.writeExecutor = store.createScript(options.writeScript ?? APPLAUSE_WRITE_SCRIPT);
    this.quotaExecutor = store.createScript(options.quotaScript ?? APPLAUSE_QUOTA_SCRIPT);
    this.sourceDenials = options.sourceDenials ?? new BoundedExpiryCache();
    this.failureCircuit = options.failureCircuit ?? new FailureCircuit({
      monotonicNow: this.monotonicNow,
    });
  }

  private async execute<T>(operation: () => Promise<T>): Promise<T> {
    const permit = this.failureCircuit.tryAcquire();
    if (!permit) throw new ApplauseStorageError();
    try {
      const result = await operation();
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
    const parsed = redisHashResultSchema.safeParse(result);
    if (!parsed.success) throw new ApplauseStorageError();
    const hash = parsed.data;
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
        : await this.store.hmget(
          this.keyspace.counts,
          ...fields,
        );
      return this.weeklyCountsFromResult(characterIds, fields, result);
    });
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
      // Both periods live in the same hash. One HMGET is cheaper, represents a
      // tighter logical snapshot, and avoids @upstash/redis pipeline error
      // deserializers throwing before `keepErrors` can expose an optional
      // historical-command failure.
      const result = await this.store.hmget(
        this.keyspace.counts,
        ...currentFields,
        ...previousFields,
      );

      const current = this.weeklyCountsFromResult(
        characterIds,
        currentFields,
        result,
      );
      let previous: Map<number, number> | undefined;
      try {
        previous = this.weeklyCountsFromResult(
          characterIds,
          previousFields,
          result,
        );
      } catch {
        // Historical data is decorative: an invalid snapshot must not turn a
        // valid current-week ranking into a failed request.
        previous = undefined;
      }
      return { current, ...(previous ? { previous } : {}) };
    });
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
        : await this.store.hmget(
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
    });
  }

  async readQuota(
    accountIdentifier: string,
    characterId?: number,
  ): Promise<ApplauseQuotaSnapshot> {
    return this.execute(async () => {
      const result = await this.quotaExecutor.execute(
        [getApplauseQuotaKeyFor(this.keyspace, accountIdentifier)],
        [encodeApplauseQuotaCommand(characterId)],
      );
      let decoded;
      try {
        decoded = decodeApplauseQuotaResult(
          result,
          characterId === undefined ? [] : [characterId],
        );
      } catch {
        throw new ApplauseStorageError();
      }
      if (decoded.kind === 'failure') {
        throw new ApplauseStorageError({ opensCircuit: false });
      }
      return decoded.quota;
    });
  }

  async apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    context: ApplauseWriteContext,
  ): Promise<ApplauseApplyResult> {
    const nowMono = this.monotonicNow();
    const { accountIdentifier } = context;
    if (this.globalDeniedUntilMono > nowMono) {
      return {
        kind: 'global-rate-limited',
        retryAfterMs: Math.max(1, this.globalDeniedUntilMono - nowMono),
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
    const characterIds = increments.map(({ characterId }) => characterId);
    const args = [encodeApplauseWriteCommand({ limits, periods, increments: [...increments] })];
    return this.execute(async () => {
      const result = await this.writeExecutor.execute(
        getApplauseWriteKeysFor(
          this.keyspace,
          context.sourceIdentifier,
          accountIdentifier,
        ),
        args,
      );
      let data;
      try {
        data = decodeApplauseWriteResult(result, characterIds);
      } catch {
        throw new ApplauseStorageError();
      }
      if (data.kind === 'failure') {
        throw new ApplauseStorageError({ opensCircuit: false });
      }
      if (data.kind === 'source-rate-limited') {
        const completedAtMono = this.monotonicNow();
        this.sourceDenials.set(
          context.sourceIdentifier,
          completedAtMono + data.retryAfterMs,
          completedAtMono,
        );
        return data;
      }
      if (data.kind === 'global-rate-limited') {
        this.globalDeniedUntilMono = this.monotonicNow() + data.retryAfterMs;
        return data;
      }
      if (data.kind === 'quota-rate-limited') {
        this.validateQuotaDenial(data);
        return data;
      }
      const batchDelta = increments.reduce((sum, increment) => sum + increment.delta, 0);
      if (data.quota.appliedDelta < batchDelta) throw new ApplauseStorageError();
      return {
        kind: 'applied' as const,
        applied: increments.map((increment, index) => ({
          ...increment,
          counts: data.applied[index].counts,
        })),
        quota: data.quota,
      };
    });
  }

  private validateQuotaDenial(
    result: Extract<ApplauseWriteResultData, { kind: 'quota-rate-limited' }>,
  ): void {
    const accountExhausted = result.quota.appliedDelta >= APPLAUSE_DAILY_QUOTA_THRESHOLD;
    const characterExhausted = result.quota.characters.some(
      ({ appliedDelta }) => appliedDelta >= APPLAUSE_CHARACTER_DAILY_QUOTA_THRESHOLD,
    );
    if (!accountExhausted && !characterExhausted) throw new ApplauseStorageError();
  }
}
