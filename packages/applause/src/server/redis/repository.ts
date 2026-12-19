import 'server-only';

import * as Effect from 'effect/Effect';
import { z } from 'zod';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import type {
  ApplauseCounts,
  ApplauseIncrement,
  ApplausePeriods,
} from '@daoyuan/applause/domain';
import type { RedisHashStore, RedisScriptExecutor, RedisScriptRunner } from '@daoyuan/redis/server';
import type {
  ApplauseApplyResult,
  ApplauseQuotaSnapshot,
  ApplauseRepository,
  ApplauseRankingPeriod,
} from '@daoyuan/applause/application';
import {
  getApplauseCountFields,
  getApplausePeriodField,
  type ApplauseStorageKeyspace,
} from './storage-keys';
import { APPLAUSE_QUOTA_SCRIPT_SOURCE, APPLAUSE_WRITE_SCRIPT_SOURCE } from './scripts/generated/script-sources';
import {
  decodeApplauseQuotaResult,
  decodeApplauseWriteResult,
  encodeApplauseQuotaCommand,
  encodeApplauseWriteCommand,
} from './scripts/script-protocol';

const storedCountSchema = z.union([
  z.number(),
  z.string().regex(/^(?:0|[1-9]\d*)$/).transform(Number),
]).pipe(z.number().int().safe().nonnegative());
const redisHashResultSchema = z.record(z.string(), z.unknown()).nullable();

type ApplauseStorageWorkload = Readonly<{ characterCount: number; fieldCount?: number }>;

export class ApplauseStorageError extends Error {
  workload?: ApplauseStorageWorkload;

  constructor(options: ErrorOptions & { workload?: ApplauseStorageWorkload } = {}) {
    super('Applause storage operation failed', options);
    this.name = 'ApplauseStorageError';
    this.workload = options.workload;
  }
}

function parseStoredCount(value: unknown): number {
  if (value === null || value === undefined) return 0;
  const parsed = storedCountSchema.safeParse(value);
  if (parsed.success) return parsed.data;
  throw new ApplauseStorageError({ cause: parsed.error });
}

function countsFromValues(values: readonly unknown[]): ApplauseCounts {
  if (values.length !== 5) {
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
  private readonly keyspace: ApplauseStorageKeyspace;
  private writeExecutor?: RedisScriptExecutor;
  private quotaExecutor?: RedisScriptExecutor;

  constructor(
    private readonly store: RedisHashStore & RedisScriptRunner,
    private readonly options: { keyspace: ApplauseStorageKeyspace; writeScript?: string; quotaScript?: string },
  ) {
    this.keyspace = options.keyspace;
  }

  private execute<T>(operation: Effect.Effect<T, unknown>, workload: ApplauseStorageWorkload): Promise<T> {
    return runPromise(operation.pipe(
      Effect.catchDefect(Effect.fail),
      Effect.mapError((error) => {
        const storageError = error instanceof ApplauseStorageError
          ? error
          : new ApplauseStorageError({ cause: error });
        storageError.workload ??= workload;
        return storageError;
      }),
    ));
  }

  private readCountFields(fields: readonly string[]): Effect.Effect<Record<string, unknown> | null, unknown> {
    if (!fields.length) return Effect.succeed(null);
    return Effect.flatMap(
      portStep(() => this.store.hmget(this.keyspace.counts, ...fields)),
      (hash) => Effect.try(() => redisHashResultSchema.parse(hash)),
    );
  }

  readPeriodRankings(
    characterIds: readonly number[],
    period: ApplauseRankingPeriod,
    periodId: string,
  ): Promise<Map<number, number>> {
    return this.execute(Effect.gen({ self: this }, function* () {
      const fields = characterIds.map((characterId) => getApplausePeriodField(characterId, period, periodId));
      const hash = yield* this.readCountFields(fields);
      return new Map(characterIds.map((id, index) => [id, parseStoredCount(hash?.[fields[index]])]));
    }), { characterCount: characterIds.length, fieldCount: characterIds.length });
  }

  readRankings(
    characterIds: readonly number[],
    periods: ApplausePeriods,
  ): Promise<Map<number, ApplauseCounts>> {
    return this.execute(Effect.gen({ self: this }, function* () {
      const fields = characterIds.flatMap((characterId) => (
        getApplauseCountFields(characterId, periods)
      ));
      const result = yield* this.readCountFields(fields);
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
    }), { characterCount: characterIds.length, fieldCount: characterIds.length * 5 });
  }

  readQuota(
    accountIdentifier: string,
    characterId?: number,
  ): Promise<ApplauseQuotaSnapshot> {
    return this.execute(Effect.gen({ self: this }, function* () {
      const executor = this.quotaExecutor ??= this.store.createScript(this.options.quotaScript ?? APPLAUSE_QUOTA_SCRIPT_SOURCE);
      const result = yield* portStep(() => executor.execute(
        [this.keyspace.accountDayLimit(accountIdentifier)],
        [encodeApplauseQuotaCommand(characterId)],
      ));
      const decoded = decodeApplauseQuotaResult(
        result,
        characterId === undefined ? [] : [characterId],
      );
      if (decoded.kind === 'failure') {
        return yield* Effect.fail(new ApplauseStorageError());
      }
      return decoded.quota;
    }), { characterCount: characterId === undefined ? 0 : 1 });
  }

  apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    accountIdentifier: string,
  ): Promise<ApplauseApplyResult> {
    const characterIds = increments.map(({ characterId }) => characterId);
    return this.execute(Effect.gen({ self: this }, function* () {
      const executor = this.writeExecutor ??= this.store.createScript(this.options.writeScript ?? APPLAUSE_WRITE_SCRIPT_SOURCE);
      const result = yield* portStep(() => executor.execute(
        [this.keyspace.counts, this.keyspace.accountDayLimit(accountIdentifier)],
        [encodeApplauseWriteCommand({ periods, increments: [...increments] })],
      ));
      // The script owns admission and its business limits atomically; its
      // decoded decision is final here.
      const data = decodeApplauseWriteResult(result, characterIds);
      if (data.kind === 'failure') return yield* Effect.fail(new ApplauseStorageError());
      if (data.kind !== 'applied') return data;
      return {
        kind: 'applied' as const,
        applied: increments.map((increment, index) => ({
          ...increment,
          counts: data.applied[index].counts,
        })),
        quota: data.quota,
      };
    }), { characterCount: increments.length });
  }
}
