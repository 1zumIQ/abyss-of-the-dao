import 'server-only';

import {
  createRedisArtifactDownloadCounts,
  type ArtifactDownloadCountAuthority,
} from '@daoyuan/registry/server/artifact-download-metrics';
import { getWorkshopArtifactRedisStore } from '@/platform/providers/redis';
import { admitWorkshopSiteRequest } from '@/platform/providers/site-rate-limit';
import { createWorkshopArtifactConsumer } from '@/platform/registry/artifact-consumer';
import {
  createArtifactDownloadService,
} from '@daoyuan/registry/server/artifact-download-service';
import {
  createMaterializedArtifactAdmissionLoader,
} from '@daoyuan/registry/server/materialized/artifact';
import {
  readDrizzlePrivateArtifactFact,
  type PrivateArtifactFactV1,
} from '@daoyuan/registry/server/artifact-download-runtime';
import {
  type ArtifactConsumerAuthenticator,
} from '@daoyuan/registry/server/artifact-consumer-auth';
import {
  type MaterializedRegistryReader,
} from '@daoyuan/registry/server/materialized/registry-reader';
import {
  type PrivateArtifactSigner,
} from '@daoyuan/registry/server/private-artifact-signer-port';
import { getWorkshopMaterializedRegistryRuntime } from '@/platform/registry/materialized-runtime';
import {
  createWorkshopPrivateArtifactSigner,
} from '#workshop/provider/artifact-signer';
import { createWorkshopBlobPlatform } from '#workshop/provider/blob';
import { resolveWorkshopR2RuntimeConfig } from '@daoyuan/blob/workshop/server/r2-runtime-config';
import { withWorkshopDb } from '@/platform/database';
import {
  resolveWorkshopDeploymentEnvironment,
} from '@daoyuan/schema/workshop-runtime-environment';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { mapAndReportWorkshopHttpFailure } from '@daoyuan/workshop-observability/server/reporter';

import {
  createWorkshopPrivateArtifactHttpHandlers,
} from './private-artifact-handler';
import {
  workshopRegistryHttpError,
} from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export function createArtifactHttpHandlers(
  dependencies: Readonly<{
    environment: WorkshopEnvironment;
    loadSnapshot: MaterializedRegistryReader;
    loadPrivateFact: (input: Readonly<{
      packageId: string;
      version: string;
    }>) => Promise<PrivateArtifactFactV1 | null>;
    authenticate: ArtifactConsumerAuthenticator;
    admitSiteRequest: typeof admitWorkshopSiteRequest;
    counts: ArtifactDownloadCountAuthority;
    signer: PrivateArtifactSigner;
    now?: () => number;
  }>,
) {
  const service = createArtifactDownloadService({
    loadAdmission: createMaterializedArtifactAdmissionLoader({
      loadSnapshot: dependencies.loadSnapshot,
      now: dependencies.now,
    }),
    loadPrivateFact: dependencies.loadPrivateFact,
    signer: dependencies.signer,
    counts: dependencies.counts,
    now: dependencies.now,
  });
  return createWorkshopPrivateArtifactHttpHandlers({
    environment: dependencies.environment,
    authenticate: dependencies.authenticate,
    admitSiteRequest: dependencies.admitSiteRequest,
    service,
  });
}

function createRuntimeHandlers(
  environment: WorkshopEnvironment = process.env,
) {
  const target = resolveWorkshopDeploymentEnvironment(environment);
  const blobConfig = resolveWorkshopR2RuntimeConfig(environment);
  if (blobConfig.environment !== target) {
    throw new TypeError('Workshop artifact Blob environment is inconsistent');
  }
  // Constructing the platform validates public/private token isolation. Only
  // the private token is passed to the signer.
  createWorkshopBlobPlatform(blobConfig);
  const now = Date.now;
  return createArtifactHttpHandlers({
    environment,
    loadSnapshot: () => getWorkshopMaterializedRegistryRuntime().loadSnapshot(),
    loadPrivateFact: (input) => withWorkshopDb(
      (database) => database.transaction(
        (transaction) => readDrizzlePrivateArtifactFact(transaction, {
          ...input,
          environment: target,
        }),
      ),
      environment,
    ),
    authenticate: createWorkshopArtifactConsumer(environment),
    admitSiteRequest: admitWorkshopSiteRequest,
    counts: createRedisArtifactDownloadCounts({
      environment: target,
      redis: getWorkshopArtifactRedisStore(environment),
    }),
    signer: createWorkshopPrivateArtifactSigner(environment, now),
    now,
  });
}

let runtimeHandlers: ReturnType<
  typeof createArtifactHttpHandlers
> | undefined;

function getRuntimeHandlers() {
  runtimeHandlers ??= createRuntimeHandlers();
  return runtimeHandlers;
}

type ArtifactRouteParameters = Promise<Readonly<Record<string, string>>>;

function handleArtifactRequest(
  method: 'GET' | 'HEAD',
  request: Request,
  params: ArtifactRouteParameters,
): Promise<Response> {
  if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
    return Promise.resolve(workshopRegistryHttpError('NOT_FOUND', {
      'Referrer-Policy': 'no-referrer',
    }));
  }
  try {
    return getRuntimeHandlers()[method](request, params);
  } catch (error) {
    const response = new Response(null, {
      status: 503,
      headers: {
        'Cache-Control': 'private, no-store',
        'Referrer-Policy': 'no-referrer',
        'Retry-After': '5',
        ...createWorkshopProviderCacheHeaders('no-store'),
      },
    });
    return Promise.resolve(mapAndReportWorkshopHttpFailure(
      error,
      'registry',
      'initialize_private_artifact_download',
      () => response,
      request,
    ));
  }
}

export const artifactHttpHandlers = Object.freeze({
  GET(request: Request, params: ArtifactRouteParameters) {
    return handleArtifactRequest('GET', request, params);
  },
  HEAD(request: Request, params: ArtifactRouteParameters) {
    return handleArtifactRequest('HEAD', request, params);
  },
});
