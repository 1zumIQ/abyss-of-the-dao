import 'server-only';

import * as Effect from 'effect/Effect';
import * as z from 'zod';
import { portStep } from '@daoyuan/effect-kit/ports';
import { runPromise } from '@daoyuan/effect-kit/run';
import { readInterruption } from '@daoyuan/monitoring/failure-facts';
import {
  APPLAUSE_RANKING_DIMENSIONS,
  type ApplauseCounts,
  type ApplauseIncrement,
  type ApplausePeriods,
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
import type { ApplauseScriptFailureReason } from './scripts/contracts';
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

/** Why Applause's Redis storage could not answer. */
export type ApplauseStorageFailureReason =
  | ApplauseScriptFailureReason
  /** The store's client gave up on the command, or the command failed. */
  | NonNullable<ReturnType<typeof readInterruption>>
  | 'store-unavailable'
  /** The reply is not the one the command answers with. */
  | 'reply-invalid';

export class ApplauseStorageError extends Error {
  readonly _tag = 'ApplauseStorageError';
  readonly reason: ApplauseStorageFailureReason;
  readonly workload: ApplauseStorageWorkload;

  constructor(
    reason: ApplauseStorageFailureReason,
    workload: ApplauseStorageWorkload,
    options?: ErrorOptions,
  ) {
    super('Applause storage operation failed', options);
    this.name = 'ApplauseStorageError';
    this.reason = reason;
    this.workload = workload;
  }
}

function parseStoredCount(value: unknown): number {
  return value === null || value === undefined ? 0 : storedCountSchema.parse(value);
}

/** One Redis command and the decoding of its reply, whose failure is named `invalid`. */
function storageStep<Reply, Value>(
  { workload, invalid, send, decode }: Readonly<{
    workload: ApplauseStorageWorkload;
    invalid: Extract<ApplauseStorageFailureReason, 'reply-invalid' | 'stored-count-invalid'>;
    send: () => Promise<Reply>;
    decode: (reply: Reply) => Value;
  }>,
): Effect.Effect<Value, ApplauseStorageError> {
  return Effect.flatMap(
    portStep(send, (cause) => new ApplauseStorageError(readInterruption(cause) ?? 'store-unavailable', workload, { cause })),
    (reply) => Effect.try({
      try: () => decode(reply),
      catch: (cause) => new ApplauseStorageError(invalid, workload, { cause }),
    }),
  );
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

  /** The stored counts of `fields`, in one snapshot; a field nobody applauded reads as zero. */
  private readCounts(
    characterCount: number,
    fields: readonly string[],
  ): Effect.Effect<ReadonlyMap<string, number>, ApplauseStorageError> {
    if (!fields.length) return Effect.succeed(new Map());
    return storageStep({
      workload: { characterCount, fieldCount: fields.length },
      invalid: 'stored-count-invalid',
      send: () => this.store.hmget(this.keyspace.counts, ...fields),
      decode: (reply) => {
        const hash = redisHashResultSchema.parse(reply);
        return new Map(fields.map((field) => [field, parseStoredCount(hash?.[field])]));
      },
    });
  }

  readPeriodRankings(
    characterIds: readonly number[],
    period: ApplauseRankingPeriod,
    periodId: string,
  ): Promise<Map<number, number>> {
    return runPromise(Effect.suspend(() => {
      const fields = characterIds.map((characterId) => getApplausePeriodField(characterId, period, periodId));
      return Effect.map(
        this.readCounts(characterIds.length, fields),
        (counts) => new Map(characterIds.map((id, index) => [id, counts.get(fields[index])!])),
      );
    }).pipe(Effect.withSpan('applause.storage.read-period-rankings')));
  }

  readRankings(
    characterIds: readonly number[],
    periods: ApplausePeriods,
  ): Promise<Map<number, ApplauseCounts>> {
    return runPromise(Effect.suspend(() => {
      const fields = characterIds.map((characterId) => getApplauseCountFields(characterId, periods));
      return Effect.map(
        this.readCounts(characterIds.length, fields.flatMap((byDimension) => Object.values(byDimension))),
        (counts) => new Map(characterIds.map((characterId, index) => [
          characterId,
          Object.fromEntries(APPLAUSE_RANKING_DIMENSIONS.map((dimension) => [
            dimension,
            counts.get(fields[index][dimension])!,
          ])) as ApplauseCounts,
        ])),
      );
    }).pipe(Effect.withSpan('applause.storage.read-rankings')));
  }

  readQuota(
    accountIdentifier: string,
    characterId?: number,
  ): Promise<ApplauseQuotaSnapshot> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const workload = { characterCount: characterId === undefined ? 0 : 1 };
      const executor = this.quotaExecutor ??= this.store.createScript(this.options.quotaScript ?? APPLAUSE_QUOTA_SCRIPT_SOURCE);
      const result = yield* storageStep({
        workload,
        invalid: 'reply-invalid',
        send: () => executor.execute(
          [this.keyspace.accountDayLimit(accountIdentifier)],
          [encodeApplauseQuotaCommand(characterId)],
        ),
        decode: (reply) => decodeApplauseQuotaResult(reply, characterId === undefined ? [] : [characterId]),
      });
      if (result.kind === 'failure') return yield* Effect.fail(new ApplauseStorageError(result.reason, workload));
      return result.quota;
    }).pipe(Effect.withSpan('applause.storage.read-quota')));
  }

  apply(
    increments: readonly ApplauseIncrement[],
    periods: ApplausePeriods,
    accountIdentifier: string,
  ): Promise<ApplauseApplyResult> {
    return runPromise(Effect.gen({ self: this }, function* () {
      const characterIds = increments.map(({ characterId }) => characterId);
      const workload = { characterCount: increments.length };
      const executor = this.writeExecutor ??= this.store.createScript(this.options.writeScript ?? APPLAUSE_WRITE_SCRIPT_SOURCE);
      // The script owns admission and its business limits atomically; its
      // decoded decision is final here.
      const data = yield* storageStep({
        workload,
        invalid: 'reply-invalid',
        send: () => executor.execute(
          [this.keyspace.counts, this.keyspace.accountDayLimit(accountIdentifier)],
          [encodeApplauseWriteCommand({ periods, increments })],
        ),
        decode: (reply) => decodeApplauseWriteResult(reply, characterIds),
      });
      if (data.kind === 'failure') return yield* Effect.fail(new ApplauseStorageError(data.reason, workload));
      if (data.kind !== 'applied') return data;
      return {
        kind: 'applied' as const,
        applied: increments.map((increment, index) => ({
          ...increment,
          counts: data.applied[index].counts,
        })),
        quota: data.quota,
      };
    }).pipe(Effect.withSpan('applause.storage.apply')));
  }
}
