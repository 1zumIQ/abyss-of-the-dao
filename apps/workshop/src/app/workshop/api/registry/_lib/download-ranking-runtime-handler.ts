import 'server-only';

import {
  createDownloadRankingService,
  createRedisArtifactDownloadAuthority,
  createUpstashArtifactRedisBoundary,
  getWorkshopMaterializedRegistryRuntime,
  readArtifactRedisConfig,
} from '@/modules/registry/server/download-ranking-runtime';
import {
  createWorkshopDownloadRankingRuntimePlatform,
} from '#workshop/provider/download-ranking-runtime';
import {
  resolveWorkshopDeploymentEnvironment,
} from '#workshop/provider/runtime-environment';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';

import { createDownloadRankingHttpHandlers } from './download-ranking-handler';
import { workshopRegistryHttpError } from './http';

function createRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const target = resolveWorkshopDeploymentEnvironment(environment);
  const authority = createRedisArtifactDownloadAuthority({
    environment: target,
    redis: createUpstashArtifactRedisBoundary(readArtifactRedisConfig(environment)),
  });
  const platform = createWorkshopDownloadRankingRuntimePlatform();
  const service = createDownloadRankingService({
    environment: target,
    loadRegistry: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
    counts: authority.counts,
    cache: platform.cache,
    background: platform.background,
  });
  return createDownloadRankingHttpHandlers({ environment, service });
}

let runtime: ReturnType<typeof createRuntime> | undefined;

function getRuntime() {
  runtime ??= createRuntime();
  return runtime;
}

export const workshopDownloadRankingRuntimeHandlers = Object.freeze({
  rankings(request: Request) {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Promise.resolve(workshopRegistryHttpError('NOT_FOUND'));
    }
    try {
      return getRuntime().rankings(request);
    } catch {
      return Promise.resolve(new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
          ...createWorkshopProviderCacheHeaders('no-store'),
        },
      }));
    }
  },
  packageCount(
    request: Request,
    params: Promise<Readonly<Record<string, string>>>,
  ) {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Promise.resolve(workshopRegistryHttpError('NOT_FOUND'));
    }
    try {
      return getRuntime().packageCount(request, params);
    } catch {
      return Promise.resolve(new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
          ...createWorkshopProviderCacheHeaders('no-store'),
        },
      }));
    }
  },
});
