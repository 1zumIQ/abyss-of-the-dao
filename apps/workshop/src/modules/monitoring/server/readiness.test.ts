import { beforeEach, describe, expect, it, vi } from 'vitest';

const dependencies = vi.hoisted(() => {
  const packageId = 'dlc:daoyuan.example';
  const version = '1.0.0';
  const artifact = Object.freeze({
    sha256: 'a'.repeat(64),
    byteLength: 1_024,
    mediaType: 'application/vnd.daoyuan.dymod+zip',
  });
  const downloadableSnapshot = Object.freeze({
    index: Object.freeze({
      packages: Object.freeze([Object.freeze({
        availability: 'available',
        packageId,
        releases: Object.freeze([Object.freeze({
          availability: 'available',
          version,
          artifact,
        })]),
      })]),
    }),
  });
  const emptySnapshot = Object.freeze({
    index: Object.freeze({ packages: Object.freeze([]) }),
  });
  const databaseExecute = vi.fn(async () => undefined);
  const transaction = Object.freeze({ kind: 'transaction' });
  const databaseTransaction = vi.fn(async (
    operation: (value: typeof transaction) => Promise<unknown>,
  ) => operation(transaction));
  const privateBlobHead = vi.fn<
    () => Promise<Readonly<{ pathname: string }> | null>
  >(async () => ({ pathname: 'current.json' }));
  const loadSnapshot = vi.fn(async (): Promise<unknown> => downloadableSnapshot);
  const privateFact = vi.fn(async () => ({
    environment: 'production',
    packageId,
    version,
    artifact,
  }));
  const workflowDispatchAssertReady = vi.fn(async () => undefined);
  return {
    databaseExecute,
    databaseTransaction,
    transaction,
    privateBlobHead,
    fixtures: {
      artifact,
      downloadableSnapshot,
      emptySnapshot,
      packageId,
      version,
    },
    createArtifactConsumerDpopVerifier: vi.fn(() => vi.fn()),
    createArtifactDpopReplayPort: vi.fn(() => ({ claimProof: vi.fn() })),
    createPrivateArtifactSigner: vi.fn(() => vi.fn()),
    createUpstashArtifactDpopReplayStore: vi.fn(() => ({ setIfAbsent: vi.fn() })),
    createVercelBlobPlatform: vi.fn(() => ({
      privateStore: { head: privateBlobHead },
    })),
    getMaterializedRegistryRuntime: vi.fn(() => ({ loadSnapshot })),
    getWorkflowDispatchService: vi.fn(() => ({
      assertReady: workflowDispatchAssertReady,
    })),
    loadSnapshot,
    parseAuthOriginRuntimeConfigSchema: vi.fn(() => ({
      config: { authOrigin: 'https://daoyuan.example' },
    })),
    parseAuthSessionRuntimeConfigSchema: vi.fn(() => ({
      config: { environment: 'production' },
    })),
    parseApplauseRuntimeConfigSchema: vi.fn(() => ({
      config: { environment: 'production' },
    })),
    privateFact,
    workflowDispatchAssertReady,
    probeArtifactRedis: vi.fn(async () => undefined),
    readArtifactRedisConfig: vi.fn(() => ({
      url: 'https://redis.example',
      token: 'redis-token',
    })),
    resolveBlobConfig: vi.fn(() => ({
      environment: 'production',
      publicToken: 'public-token',
      privateToken: 'private-token',
    })),
    withWorkshopDb: vi.fn(async (
      operation: (database: Readonly<{
        execute: typeof databaseExecute;
        transaction: typeof databaseTransaction;
      }>) => Promise<unknown>,
    ) => operation({
      execute: databaseExecute,
      transaction: databaseTransaction,
    })),
  };
});

const {
  artifact,
  downloadableSnapshot,
  emptySnapshot,
  packageId,
  version,
} = dependencies.fixtures;

vi.mock('@daoyuan/auth/session/config', () => ({
  parseAuthOriginRuntimeConfigSchema:
    dependencies.parseAuthOriginRuntimeConfigSchema,
  parseAuthSessionRuntimeConfigSchema:
    dependencies.parseAuthSessionRuntimeConfigSchema,
}));

vi.mock('@daoyuan/catalog/applause/protocol', () => ({
  parseApplauseRuntimeConfigSchema:
    dependencies.parseApplauseRuntimeConfigSchema,
}));

vi.mock('@/modules/registry/server/artifact-download-metrics', () => ({
  probeUpstashArtifactRedisReadiness: dependencies.probeArtifactRedis,
  readArtifactRedisConfig: dependencies.readArtifactRedisConfig,
}));

vi.mock('@/modules/registry/server/artifact-download-runtime', () => ({
  createArtifactConsumerDpopVerifier:
    dependencies.createArtifactConsumerDpopVerifier,
  createArtifactDpopReplayPort: dependencies.createArtifactDpopReplayPort,
  createUpstashArtifactDpopReplayStore:
    dependencies.createUpstashArtifactDpopReplayStore,
  getWorkshopMaterializedRegistryRuntime:
    dependencies.getMaterializedRegistryRuntime,
  readDrizzlePrivateArtifactFact: dependencies.privateFact,
}));

vi.mock('#workshop/provider/artifact-signer', () => ({
  createWorkshopPrivateArtifactSigner: dependencies.createPrivateArtifactSigner,
}));

vi.mock('#workshop/provider/blob', () => ({
  createWorkshopBlobPlatform: dependencies.createVercelBlobPlatform,
  resolveWorkshopBlobProviderConfig: dependencies.resolveBlobConfig,
}));

vi.mock('@/platform/database/server', () => ({
  withWorkshopDb: dependencies.withWorkshopDb,
}));

vi.mock('@/platform/providers/workflow-dispatch-runtime', () => ({
  getWorkshopWorkflowDispatchService: dependencies.getWorkflowDispatchService,
}));

import {
  probeWorkshopAuthoringReadiness,
  probeWorkshopDownloadsReadiness,
} from './readiness';

const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  VERCEL_ENV: 'production',
});

beforeEach(() => {
  vi.clearAllMocks();
  dependencies.databaseExecute.mockResolvedValue(undefined);
  dependencies.databaseTransaction.mockImplementation(async (operation) => (
    operation(dependencies.transaction)
  ));
  dependencies.privateBlobHead.mockResolvedValue({ pathname: 'current.json' });
  dependencies.loadSnapshot.mockResolvedValue(downloadableSnapshot);
  dependencies.privateFact.mockResolvedValue({
    environment: 'production',
    packageId,
    version,
    artifact,
  });
  dependencies.parseAuthOriginRuntimeConfigSchema.mockReturnValue({
    config: { authOrigin: 'https://daoyuan.example' },
  });
  dependencies.parseAuthSessionRuntimeConfigSchema.mockReturnValue({
    config: { environment: 'production' },
  });
  dependencies.parseApplauseRuntimeConfigSchema.mockReturnValue({
    config: { environment: 'production' },
  });
  dependencies.readArtifactRedisConfig.mockReturnValue({
    url: 'https://redis.example',
    token: 'redis-token',
  });
  dependencies.resolveBlobConfig.mockReturnValue({
    environment: 'production',
    publicToken: 'public-token',
    privateToken: 'private-token',
  });
});

describe('Workshop authoring readiness composition', () => {
  it('probes the database and exact private Registry pointer', async () => {
    await expect(probeWorkshopAuthoringReadiness(environment))
      .resolves.toBeUndefined();

    expect(dependencies.withWorkshopDb)
      .toHaveBeenCalledExactlyOnceWith(expect.any(Function), environment);
    expect(dependencies.databaseExecute).toHaveBeenCalledOnce();
    expect(dependencies.workflowDispatchAssertReady).toHaveBeenCalledOnce();
    expect(dependencies.resolveBlobConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.createVercelBlobPlatform)
      .toHaveBeenCalledExactlyOnceWith({
        environment: 'production',
        publicToken: 'public-token',
        privateToken: 'private-token',
      });
    expect(dependencies.privateBlobHead)
      .toHaveBeenCalledExactlyOnceWith(
        'workshop-static/registry/v1/current.json',
      );
  });

  it('fails when the private Registry pointer is absent', async () => {
    dependencies.privateBlobHead.mockResolvedValueOnce(null);

    await expect(probeWorkshopAuthoringReadiness(environment))
      .rejects.toThrow('Workshop Blob current pointer is unavailable');
  });
});

describe('Workshop downloads readiness composition', () => {
  it('checks the serving Registry, representative private fact, Redis, and download config', async () => {
    await expect(probeWorkshopDownloadsReadiness(environment))
      .resolves.toBeUndefined();

    expect(dependencies.parseAuthSessionRuntimeConfigSchema)
      .toHaveBeenCalledWith(environment);
    expect(dependencies.parseAuthOriginRuntimeConfigSchema)
      .toHaveBeenCalledWith(environment);
    expect(dependencies.parseApplauseRuntimeConfigSchema)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.resolveBlobConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.readArtifactRedisConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.createArtifactDpopReplayPort).toHaveBeenCalledOnce();
    expect(dependencies.createArtifactConsumerDpopVerifier).toHaveBeenCalledOnce();
    expect(dependencies.createPrivateArtifactSigner)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.loadSnapshot).toHaveBeenCalledOnce();
    expect(dependencies.privateFact).toHaveBeenCalledExactlyOnceWith(
      dependencies.transaction,
      { packageId, version, environment: 'production' },
    );
    expect(dependencies.databaseExecute).not.toHaveBeenCalled();
    expect(dependencies.probeArtifactRedis)
      .toHaveBeenCalledExactlyOnceWith({
        url: 'https://redis.example',
        token: 'redis-token',
      });
  });

  it('treats an empty download catalog as healthy after a minimal Neon query', async () => {
    dependencies.loadSnapshot.mockResolvedValueOnce(emptySnapshot);

    await expect(probeWorkshopDownloadsReadiness(environment))
      .resolves.toBeUndefined();

    expect(dependencies.privateFact).not.toHaveBeenCalled();
    expect(dependencies.databaseTransaction).not.toHaveBeenCalled();
    expect(dependencies.databaseExecute).toHaveBeenCalledOnce();
  });

  it('fails when the representative private artifact does not match the Registry', async () => {
    dependencies.privateFact.mockResolvedValueOnce({
      environment: 'production',
      packageId,
      version,
      artifact: { ...artifact, sha256: 'b'.repeat(64) },
    });

    await expect(probeWorkshopDownloadsReadiness(environment))
      .rejects.toThrow('Workshop private artifact fact is unavailable');
  });

  it('fails before any provider probe when configuration is not production', async () => {
    dependencies.parseAuthSessionRuntimeConfigSchema.mockReturnValueOnce({
      config: { environment: 'preview' },
    });

    await expect(probeWorkshopDownloadsReadiness(environment))
      .rejects.toThrow('Workshop download configuration is unavailable');

    expect(dependencies.loadSnapshot).not.toHaveBeenCalled();
    expect(dependencies.withWorkshopDb).not.toHaveBeenCalled();
    expect(dependencies.probeArtifactRedis).not.toHaveBeenCalled();
    expect(dependencies.createPrivateArtifactSigner).not.toHaveBeenCalled();
  });
});
