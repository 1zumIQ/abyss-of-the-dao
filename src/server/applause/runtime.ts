import 'server-only';

import { Redis } from '@upstash/redis';
import { getCache } from '@vercel/functions';
import { after } from 'next/server';
import {
  getApplauseFingerprintIdentifier,
  getApplauseSourceIdentifier,
  readApplauseRuntimeConfig,
  type ApplauseRuntimeConfig,
} from './config';
import { createVercelRuntimeRankingCache } from './ranking-cache';
import {
  createApplauseRankingSnapshotService,
  type ApplauseRankingSnapshots,
} from './ranking-snapshots';
import { createRedisOperationDeadline } from './redis-operation-deadline';
import { APPLAUSE_QUOTA_SCRIPT } from './quota-script';
import { createApplauseStorageKeyspace } from './storage-keys';
import { UpstashApplauseRepository, type ApplauseRepository } from './store';
import {
  createApplauseScriptExecutor,
  createApplauseWriteExecutor,
} from './write-script-executor';

export type ApplauseRuntimeServices = {
  config: ApplauseRuntimeConfig;
  repository: ApplauseRepository;
  rankingSnapshots: ApplauseRankingSnapshots;
  identifySource(header: string | null): { identifier: string; unknown: boolean };
  identifyFingerprint(
    ipHeader: string | null,
    ja4Header: string | null,
  ): { identifier: string; unknown: boolean };
};

let cachedServices: ApplauseRuntimeServices | undefined;
let cachedSignature = '';
const WRITE_REDIS_OPERATION_DEADLINE_MS = 2_000;
// The 15s propagation budget reserves its final 4s for a cache miss and one
// active client request. Leave one second for Function work and the response
// trip, so the HMGET cannot consume the browser's whole 4s request deadline.
// Writes and quota remain at 2s.
const RANKING_READ_REDIS_OPERATION_DEADLINE_MS = 3_000;

function configSignature(config: ApplauseRuntimeConfig): string {
  return [
    config.environment,
    config.redisUrl,
    config.redisToken,
    Buffer.from(config.ipHmacSecret).toString('base64'),
  ].join('\u0000');
}

export function getApplauseRuntimeServices(): ApplauseRuntimeServices {
  const config = readApplauseRuntimeConfig();
  const signature = configSignature(config);
  if (cachedServices && cachedSignature === signature) return cachedServices;

  const deadline = createRedisOperationDeadline(WRITE_REDIS_OPERATION_DEADLINE_MS);
  const redis = new Redis({
    url: config.redisUrl,
    token: config.redisToken,
    retry: { retries: 0 },
    signal: deadline.signal,
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  const writeExecutor = createApplauseWriteExecutor(redis);
  const quotaExecutor = createApplauseScriptExecutor(redis, APPLAUSE_QUOTA_SCRIPT);
  const repository = new UpstashApplauseRepository(redis, {
    keyspace: createApplauseStorageKeyspace(config.environment),
    writeExecutor,
    quotaExecutor,
    runRedisOperation: deadline.run,
    runRankingReadOperation: <T>(operation: () => Promise<T>) => deadline.runWithTimeout(
      RANKING_READ_REDIS_OPERATION_DEADLINE_MS,
      operation,
    ),
  });
  const rankingCache = createVercelRuntimeRankingCache({
    environment: config.environment,
    getRuntimeCache: () => getCache({
      namespace: 'daoyuan-applause',
      namespaceSeparator: ':',
    }),
  });

  cachedServices = {
    config,
    repository,
    rankingSnapshots: createApplauseRankingSnapshotService(repository, rankingCache, {
      schedule(task) {
        after(task);
      },
    }),
    identifySource(header) {
      return getApplauseSourceIdentifier(header, config.ipHmacSecret);
    },
    identifyFingerprint(ipHeader, ja4Header) {
      return getApplauseFingerprintIdentifier(ipHeader, ja4Header, config.ipHmacSecret);
    },
  };
  cachedSignature = signature;
  return cachedServices;
}

export function resetApplauseRuntimeForTests(): void {
  cachedServices = undefined;
  cachedSignature = '';
}
