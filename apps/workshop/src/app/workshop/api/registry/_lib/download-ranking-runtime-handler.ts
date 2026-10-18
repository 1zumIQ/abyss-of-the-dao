import 'server-only';

import { getCache } from '@vercel/functions';
import { after } from 'next/server';

import {
  createDownloadRankingService,
  createRedisArtifactDownloadAuthority,
  createUpstashArtifactRedisBoundary,
  getWorkshopMaterializedRegistryRuntime,
  readArtifactRedisConfig,
} from '@/modules/registry/server/download-ranking-runtime';

import { createDownloadRankingHttpHandlers } from './download-ranking-handler';
import { workshopRegistryHttpError } from './http';

function deploymentEnvironment(
  environment: Readonly<Record<string, string | undefined>>,
): 'preview' | 'production' {
  return environment.VERCEL_ENV === 'production' ? 'production' : 'preview';
}

function createRuntime(
  environment: Readonly<Record<string, string | undefined>> = process.env,
) {
  const target = deploymentEnvironment(environment);
  const authority = createRedisArtifactDownloadAuthority({
    environment: target,
    redis: createUpstashArtifactRedisBoundary(readArtifactRedisConfig(environment)),
  });
  const service = createDownloadRankingService({
    environment: target,
    loadRegistry: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
    counts: authority.counts,
    cache: getCache({
      namespace: 'daoyuan-workshop-artifact-downloads',
      namespaceSeparator: ':',
    }),
    background: Object.freeze({ schedule: after }),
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
          'Vercel-CDN-Cache-Control': 'no-store',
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
          'Vercel-CDN-Cache-Control': 'no-store',
        },
      }));
    }
  },
});
