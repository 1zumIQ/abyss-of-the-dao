import 'server-only';

import { createRedisArtifactDownloadCounts } from '@daoyuan/registry/server/artifact-download-metrics';
import { createDownloadRankingService } from '@daoyuan/registry/server/download-rankings';
import { getWorkshopArtifactRedisStore } from '@/platform/providers/redis';
import { getWorkshopMaterializedRegistryRuntime } from '@/platform/registry/materialized-runtime';
import {
  createWorkshopDownloadRankingRuntimeCache,
} from '#workshop/provider/download-ranking-runtime';
import { deferWorkshopTask } from '#workshop/provider/request-lifecycle';
import {
  resolveWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';
import { runFailurePhaseSync } from '@daoyuan/monitoring/failure-phase';

import { createDownloadRankingHttpHandlers } from './download-ranking-handler';
import { workshopRegistryHttpError } from './http';

function createRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const target = resolveWorkshopDeploymentEnvironment(environment);
  const counts = createRedisArtifactDownloadCounts({
    environment: target,
    redis: getWorkshopArtifactRedisStore(environment),
  });
  const service = createDownloadRankingService({
    environment: target,
    loadRegistry: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
    readCurrent: () => getWorkshopMaterializedRegistryRuntime().readCurrent(),
    counts,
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

type DownloadRankingRuntime = ReturnType<typeof createRuntime>;

/** Gates the zone, then answers runtime initialization failure with a retryable 503. */
function runWithRuntime(
  request: Request,
  operation: string,
  handle: (runtime: DownloadRankingRuntime) => Promise<Response>,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return Promise.resolve(workshopRegistryHttpError('NOT_FOUND'));
  }
  try {
    return handle(getRuntime());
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
      operation,
      () => response,
      request,
    ));
  }
}

export const workshopDownloadRankingRuntimeHandlers = Object.freeze({
  rankings(request: Request) {
    return runWithRuntime(request, 'initialize_download_rankings', runtime => (
      runtime.rankings(request)
    ));
  },
  packageCount(
    request: Request,
    params: Promise<Readonly<Record<string, string>>>,
  ) {
    return runWithRuntime(request, 'initialize_package_download_count', runtime => (
      runtime.packageCount(request, params)
    ));
  },
  packageCounts(request: Request) {
    return runWithRuntime(request, 'initialize_package_download_counts', runtime => (
      runtime.packageCounts(request)
    ));
  },
});
