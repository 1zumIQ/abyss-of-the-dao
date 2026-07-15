import 'server-only';

import { getCache } from '@vercel/functions';
import { after } from 'next/server';
import { createUpstashRedisStore } from '../redis/upstash-store';
import { readAuthSessionRuntimeConfig } from '../auth/config';
import { getApplauseAccountIdentifier, readRequestSession } from '../auth/session';
import {
  getApplauseSourceIdentifier,
  readApplauseRuntimeConfig,
  type ApplauseRuntimeConfig,
} from './config';
import { createVercelRuntimeRankingCache } from './ranking-cache';
import {
  createApplauseRankingSnapshotService,
  type ApplauseRankingSnapshots,
} from './ranking-snapshots';
import type { ApplauseRepository } from './repository';
import { RedisApplauseRepository } from './redis/repository';
import { createApplauseStorageKeyspace } from './redis/storage-keys';

export type ApplauseRuntimeServices = {
  config: ApplauseRuntimeConfig;
  repository: ApplauseRepository;
  rankingSnapshots: ApplauseRankingSnapshots;
  identifySource(header: string | null): { identifier: string; unknown: boolean };
  authenticateAccount(request: Request): Promise<{ identifier: string } | null>;
};

let cachedServices: ApplauseRuntimeServices | undefined;
let cachedSignature = '';
const REDIS_OPERATION_DEADLINE_MS = 2_000;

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

  const redisStore = createUpstashRedisStore({
    url: config.redisUrl,
    token: config.redisToken,
    operationDeadlineMs: REDIS_OPERATION_DEADLINE_MS,
  });
  const repository = new RedisApplauseRepository(redisStore, {
    keyspace: createApplauseStorageKeyspace(config.environment),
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
    async authenticateAccount(request) {
      const authConfig = readAuthSessionRuntimeConfig();
      const requestSession = await readRequestSession(request, authConfig);
      return requestSession
        ? { identifier: getApplauseAccountIdentifier(requestSession.session.id, authConfig) }
        : null;
    },
  };
  cachedSignature = signature;
  return cachedServices;
}

export function resetApplauseRuntimeForTests(): void {
  cachedServices = undefined;
  cachedSignature = '';
}
