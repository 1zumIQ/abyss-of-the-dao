import 'server-only';

import {
  readAuthSessionRuntimeConfig,
} from '@daoyuan/auth/session/config';

import {
  createArtifactConsumerAuthenticator,
  createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort,
  createArtifactDownloadService,
  createMaterializedArtifactAdmissionLoader,
  createRedisArtifactDownloadAuthority,
  createUpstashArtifactDpopReplayStore,
  createUpstashArtifactRedisBoundary,
  getWorkshopMaterializedRegistryRuntime,
  readArtifactRedisConfig,
  readDrizzlePrivateArtifactFact,
  type ArtifactConsumerAuthenticator,
  type ArtifactConsumerLimiter,
  type ArtifactDownloadCountAuthority,
  type MaterializedRegistryReader,
  type PrivateArtifactFactV1,
  type PrivateArtifactSigner,
} from '@/modules/registry/server/artifact-download-runtime';
import {
  createWorkshopPrivateArtifactSigner,
} from '#workshop/provider/artifact-signer';
import {
  createWorkshopBlobPlatform,
  resolveWorkshopBlobProviderConfig,
} from '#workshop/provider/blob';
import {
  withWorkshopDb,
} from '@/platform/database/server/client';
import {
  resolveWorkshopDeploymentEnvironment,
} from '#workshop/provider/runtime-environment';
import {
  createWorkshopProviderCacheHeaders,
} from '#workshop/provider/cache-headers';
import { reportWorkshopFailure } from '@/platform/observability/server/reporter';

import {
  createWorkshopPrivateArtifactHttpHandlers,
} from './private-artifact-handler';
import {
  workshopRegistryHttpError,
} from './http';

type WorkshopEnvironment = Readonly<Record<string, string | undefined>>;

export function createWorkshopMaterializedRegistryArtifactHttpHandlers(
  dependencies: Readonly<{
    environment: WorkshopEnvironment;
    loadSnapshot: MaterializedRegistryReader;
    loadPrivateFact: (input: Readonly<{
      packageId: string;
      version: string;
    }>) => Promise<PrivateArtifactFactV1 | null>;
    authenticate: ArtifactConsumerAuthenticator;
    limiter: ArtifactConsumerLimiter;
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
    limiter: dependencies.limiter,
    service,
  });
}

function createRuntimeHandlers(
  environment: WorkshopEnvironment = process.env,
) {
  const target = resolveWorkshopDeploymentEnvironment(environment);
  const blobConfig = resolveWorkshopBlobProviderConfig(environment);
  if (blobConfig.environment !== target) {
    throw new TypeError('Workshop artifact Blob environment is inconsistent');
  }
  // Constructing the platform validates public/private token isolation. Only
  // the private token is passed to the signer.
  createWorkshopBlobPlatform(blobConfig);
  const redisConfig = readArtifactRedisConfig(environment);
  const authEnvironment = readAuthSessionRuntimeConfig(environment).environment;
  const redis = createRedisArtifactDownloadAuthority({
    environment: target,
    redis: createUpstashArtifactRedisBoundary(redisConfig),
  });
  const dpopReplay = createArtifactDpopReplayPort({
    environment: authEnvironment,
    store: createUpstashArtifactDpopReplayStore(redisConfig),
  });
  const now = Date.now;
  return createWorkshopMaterializedRegistryArtifactHttpHandlers({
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
    authenticate: createArtifactConsumerAuthenticator({
      dpopVerifier: createArtifactConsumerDpopVerifier({
        environment,
        replay: dpopReplay,
      }),
    }),
    limiter: redis.limiter,
    counts: redis.counts,
    signer: createWorkshopPrivateArtifactSigner(environment, now),
    now,
  });
}

let runtimeHandlers: ReturnType<
  typeof createWorkshopMaterializedRegistryArtifactHttpHandlers
> | undefined;

function getRuntimeHandlers() {
  runtimeHandlers ??= createRuntimeHandlers();
  return runtimeHandlers;
}

export const workshopMaterializedRegistryArtifactHttpHandlers = Object.freeze({
  GET(request: Request, params: Promise<Readonly<Record<string, string>>>) {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Promise.resolve(workshopRegistryHttpError('NOT_FOUND', {
        'Referrer-Policy': 'no-referrer',
      }));
    }
    try {
      return getRuntimeHandlers().GET(request, params);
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
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'initialize_private_artifact_download',
        httpStatus: response.status,
        method: 'GET',
      }, request);
      return Promise.resolve(response);
    }
  },
  HEAD(request: Request, params: Promise<Readonly<Record<string, string>>>) {
    if (process.env.DAOYUAN_WORKSHOP_ZONE_ENABLED !== 'true') {
      return Promise.resolve(workshopRegistryHttpError('NOT_FOUND', {
        'Referrer-Policy': 'no-referrer',
      }));
    }
    try {
      return getRuntimeHandlers().HEAD(request, params);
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
      reportWorkshopFailure(error, {
        boundary: 'http',
        subsystem: 'registry',
        operation: 'initialize_private_artifact_download',
        httpStatus: response.status,
        method: 'HEAD',
      }, request);
      return Promise.resolve(response);
    }
  },
});
