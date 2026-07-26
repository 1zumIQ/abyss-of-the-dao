import 'server-only';

import { getCache } from '@vercel/functions';
import { after } from 'next/server';
import { readAuthPrincipal } from '@/modules/auth/server/principal';
import { readDpopConsumerRuntimeConfig } from '@/modules/auth/server';
import {
  RedisDpopSecurityRepository,
  authenticateDpopConsumerRequest,
} from '@/modules/auth/dpop-consumer/server';
import type { ApplauseRepository } from '@/modules/catalog/applause/application';
import {
  createUpstashRedisStore,
  readRedisRestConfig,
} from '@/platform/redis/server';
import {
  getApplauseAccountIdentifier,
  getApplauseSourceIdentifier,
  readApplauseRuntimeConfig,
  type ApplauseRuntimeConfig,
} from './config';
import { createVercelRuntimeRankingCache } from './ranking-cache';
import {
  createApplauseRankingSnapshotService,
  type ApplauseRankingSnapshots,
} from './ranking-snapshots';
import { RedisApplauseRepository } from './redis/repository';
import { createApplauseStorageKeyspace } from './redis/storage-keys';
import type { FeaturedTopDatasetLoader } from './featured-top';

export type ApplauseCatalogRuntime = {
  publishedVersionKeys: readonly string[];
  featuredTopDatasetFingerprint: string;
  loadFeaturedTopDataset: FeaturedTopDatasetLoader;
};

export type ApplauseRuntimeServices = {
  config: ApplauseRuntimeConfig;
  repository: ApplauseRepository;
  rankingSnapshots: ApplauseRankingSnapshots;
  identifySource(header: string | null): { identifier: string; unknown: boolean };
  authenticateAccount(request: Request): Promise<
    | { identifier: string }
    | { rateLimited: true; retryAfterSeconds: number }
    | { unavailable: true }
    | null
  >;
};

let cachedServices: ApplauseRuntimeServices | undefined;
let cachedSignature = '';
const REDIS_OPERATION_DEADLINE_MS = 2_000;

function configSignature(
  config: ApplauseRuntimeConfig,
  redis: { url: string; token: string },
  catalog: ApplauseCatalogRuntime,
): string {
  return [
    config.environment,
    redis.url,
    redis.token,
    Buffer.from(config.ipHmacSecret).toString('base64'),
    catalog.featuredTopDatasetFingerprint,
    catalog.publishedVersionKeys.join(','),
  ].join('\u0000');
}

export function getApplauseRuntimeServices(
  catalog: ApplauseCatalogRuntime,
): ApplauseRuntimeServices {
  const config = readApplauseRuntimeConfig();
  const redis = readRedisRestConfig();
  const signature = configSignature(config, redis, catalog);
  if (cachedServices && cachedSignature === signature) return cachedServices;

  const redisStore = createUpstashRedisStore({
    ...redis,
    operationDeadlineMs: REDIS_OPERATION_DEADLINE_MS,
    retry: { retries: 0 },
    enableAutoPipelining: false,
    enableTelemetry: false,
  });
  const repository = new RedisApplauseRepository(redisStore, {
    keyspace: createApplauseStorageKeyspace(config.environment),
  });
  const dpopSecurityRepository = new RedisDpopSecurityRepository(redisStore, {
    environment: config.environment,
  });
  const rankingCache = createVercelRuntimeRankingCache({
    environment: config.environment,
    featuredTopDatasetFingerprint: catalog.featuredTopDatasetFingerprint,
    publishedVersionKeys: catalog.publishedVersionKeys,
    getRuntimeCache: () => getCache({
      namespace: 'daoyuan-applause',
      namespaceSeparator: ':',
    }),
  });

  cachedServices = {
    config,
    repository,
    rankingSnapshots: createApplauseRankingSnapshotService(
      repository,
      rankingCache,
      {
        schedule(task) {
          after(task);
        },
      },
      {
        publishedVersionKeys: catalog.publishedVersionKeys,
        loadFeaturedTopDataset: catalog.loadFeaturedTopDataset,
      },
    ),
    identifySource(header) {
      return getApplauseSourceIdentifier(header, config.ipHmacSecret);
    },
    async authenticateAccount(request) {
      const hasDpopCredential = request.headers.has('authorization')
        || request.headers.has('dpop');
      if (hasDpopCredential) {
        let authConfig;
        try {
          authConfig = readDpopConsumerRuntimeConfig();
        } catch {
          return { unavailable: true };
        }
        const authentication = await authenticateDpopConsumerRequest(
          request,
          authConfig,
          dpopSecurityRepository,
        );
        switch (authentication.kind) {
          case 'authenticated':
            return { identifier: authentication.subject };
          case 'unauthorized':
            return null;
          case 'rate-limited':
            return {
              rateLimited: true,
              retryAfterSeconds: authentication.retryAfterSeconds,
            };
          case 'unavailable':
            return { unavailable: true };
        }
      }
      const principal = await readAuthPrincipal(request);
      return principal
        ? { identifier: getApplauseAccountIdentifier(principal.subject, config) }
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
