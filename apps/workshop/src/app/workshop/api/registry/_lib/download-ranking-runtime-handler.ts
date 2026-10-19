import 'server-only';

import {
  createDownloadRankingService,
  createRedisArtifactDownloadAuthority,
  createUpstashArtifactRedisBoundary,
  getWorkshopMaterializedRegistryRuntime,
  readArtifactRedisConfig,
} from '@/modules/registry/server/download-ranking-runtime';
import {
  createWorkshopDownloadRankingRuntimeCache,
} from '#workshop/provider/download-ranking-runtime';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import {
  resolveWorkshopDeploymentEnvironment,
} from '#workshop/provider/runtime-environment';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { mapAndReportWorkshopHttpFailure } from '@/platform/observability/server/reporter';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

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
  const service = createDownloadRankingService({
    environment: target,
    loadRegistry: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
    counts: authority.counts,
    cache: createWorkshopDownloadRankingRuntimeCache(),
    background: { schedule: deferWorkshopTask },
  });
  return createDownloadRankingHttpHandlers({ environment, service });
}

let runtime: ReturnType<typeof createRuntime> | undefined;

function getRuntime() {
  runtime ??= runFailurePhaseSync('runtime_initialization', createRuntime);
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
      return Promise.resolve(mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'initialize_download_rankings',
        () => response,
        request,
      ));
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
      return Promise.resolve(mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'initialize_package_download_count',
        () => response,
        request,
      ));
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
      return Promise.resolve(mapAndReportWorkshopHttpFailure(
        error,
        'registry',
        'initialize_package_download_counts',
        () => response,
        request,
      ));
    }
  },
});
