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
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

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
    } catch (error) {
      const response = new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
          ...createWorkshopProviderCacheHeaders('no-store'),
        },
      });
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'initialize_download_rankings',
        httpStatus: response.status,
      }, request);
      return Promise.resolve(response);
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
    } catch (error) {
      const response = new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
          ...createWorkshopProviderCacheHeaders('no-store'),
        },
      });
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'initialize_package_download_count',
        httpStatus: response.status,
      }, request);
      return Promise.resolve(response);
    }
  },
  packageCounts(request: Request) {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Promise.resolve(workshopRegistryHttpError('NOT_FOUND'));
    }
    try {
      return getRuntime().packageCounts(request);
    } catch (error) {
      const response = new Response(null, {
        status: 503,
        headers: {
          'Cache-Control': 'no-store',
          'Retry-After': '5',
          ...createWorkshopProviderCacheHeaders('no-store'),
        },
      });
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'initialize_package_download_counts',
        httpStatus: response.status,
      }, request);
      return Promise.resolve(response);
    }
  },
});
