import 'server-only';

import { after } from 'next/server';
import { readAuthPrincipal } from '@/modules/auth/server/principal';
import { AuthConfigError, readDpopConsumerRuntimeConfig } from '@/modules/auth/server';
import {
  RedisDpopSecurityRepository,
  authenticateDpopConsumerRequest,
  type DpopSecurityFailure,
} from '@/modules/auth/dpop-consumer/server';
import type { ApplauseRepository } from '@daoyuan/applause/application';
import { createWikiRedisStore, readRedisRestConfig } from '@/platform/redis/server';
import {
  createWikiProviderRankingCache,
} from '#wiki/provider/ranking-cache';
import {
  getApplauseAccountIdentifier,
  getApplauseSourceIdentifier,
  readTrustedClientIpHeader,
  readApplauseRuntimeConfig,
  type ApplauseRuntimeConfig,
} from './config';
import {
  createApplauseRankingSnapshotService,
  type ApplauseRankingSnapshots,
} from '@daoyuan/applause/server/ranking-snapshots';
import { createApplauseStorageKeyspace, RedisApplauseRepository } from '@daoyuan/applause/server/redis';
import type { FeaturedTopDatasetLoader } from '@daoyuan/applause/server/featured-top';

export type ApplauseCatalogRuntime = {
  publishedVersionKeys: readonly string[];
  featuredTopDatasetFingerprint: string;
  loadFeaturedTopDataset: FeaturedTopDatasetLoader;
};

export type ApplauseRuntimeServices = {
  config: ApplauseRuntimeConfig;
  repository: ApplauseRepository;
  rankingSnapshots: ApplauseRankingSnapshots;
  identifySource(request: Request): { identifier: string; unknown: boolean };
  authenticateAccount(request: Request): Promise<
    | { identifier: string }
    | { rateLimited: true; retryAfterSeconds: number }
    | ({ unavailable: true } & (DpopSecurityFailure | { stage: 'config'; reason: 'invalid-config'; cause?: unknown }))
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

  const redisStore = createWikiRedisStore(redis, REDIS_OPERATION_DEADLINE_MS);
  const repository = new RedisApplauseRepository(redisStore, {
    keyspace: createApplauseStorageKeyspace(config.environment),
  });
  const dpopSecurityRepository = new RedisDpopSecurityRepository(redisStore, {
    environment: config.environment,
  });
  const rankingCache = createWikiProviderRankingCache({
    environment: config.environment,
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
    ),
    identifySource(request) {
      return getApplauseSourceIdentifier(
        readTrustedClientIpHeader(request),
        config.ipHmacSecret,
      );
    },
    async authenticateAccount(request) {
      const hasDpopCredential = request.headers.has('authorization')
        || request.headers.has('dpop');
      if (hasDpopCredential) {
        let authConfig;
        try {
          authConfig = readDpopConsumerRuntimeConfig();
        } catch (cause) {
          return { unavailable: true, stage: 'config', reason: 'invalid-config', cause };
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
            return { unavailable: true, stage: authentication.stage, reason: authentication.reason, cause: authentication.cause };
        }
      }
      try {
        const principal = await readAuthPrincipal(request);
        return principal
          ? { identifier: getApplauseAccountIdentifier(principal.subject, config) }
          : null;
      } catch (error) {
        if (error instanceof AuthConfigError) {
          return { unavailable: true, stage: 'config', reason: 'invalid-config', cause: error };
        }
        throw error;
      }
    },
  };
  cachedSignature = signature;
  return cachedServices;
}

export function resetApplauseRuntimeForTests(): void {
  cachedServices = undefined;
  cachedSignature = '';
}
