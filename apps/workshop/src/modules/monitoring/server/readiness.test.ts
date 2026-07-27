import { beforeEach, describe, expect, it, vi } from 'vitest';

const dependencies = vi.hoisted(() => {
  const databaseExecute = vi.fn(async () => undefined);
  const privateBlobHead = vi.fn<
    () => Promise<Readonly<{ pathname: string }> | null>
  >(async () => ({ pathname: 'current.json' }));
  return {
    databaseExecute,
    privateBlobHead,
    createVercelBlobPlatform: vi.fn(() => ({
      privateStore: { head: privateBlobHead },
    })),
    parseAuthOriginRuntimeConfigSchema: vi.fn(() => ({
      config: { publicOrigin: 'https://daoyuan.example' },
    })),
    parseAuthSessionRuntimeConfigSchema: vi.fn(() => ({
      config: { environment: 'production' },
    })),
    parseApplauseRuntimeConfigSchema: vi.fn(() => ({
      config: { environment: 'production' },
    })),
    probeArtifactRedis: vi.fn(async () => undefined),
    probeRegistry: vi.fn(async () => undefined),
    readArtifactRedisConfig: vi.fn(() => ({ environment: 'production' })),
    resolveBlobConfig: vi.fn(() => ({ environment: 'production' })),
    withWorkshopDb: vi.fn(async (
      operation: (database: Readonly<{
        execute: typeof databaseExecute;
      }>) => Promise<unknown>,
    ) => operation({ execute: databaseExecute })),
  };
});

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

vi.mock('@/platform/blob/server', () => ({
  createVercelBlobPlatform: dependencies.createVercelBlobPlatform,
  resolveWorkshopRuntimeBlobConfig: dependencies.resolveBlobConfig,
}));

vi.mock('@/platform/database/server', () => ({
  withWorkshopDb: dependencies.withWorkshopDb,
}));

vi.mock('./registry-readiness', () => ({
  probeWorkshopRegistryReadiness: dependencies.probeRegistry,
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
  dependencies.privateBlobHead.mockResolvedValue({ pathname: 'current.json' });
  dependencies.parseAuthOriginRuntimeConfigSchema.mockReturnValue({
    config: { publicOrigin: 'https://daoyuan.example' },
  });
  dependencies.parseAuthSessionRuntimeConfigSchema.mockReturnValue({
    config: { environment: 'production' },
  });
  dependencies.parseApplauseRuntimeConfigSchema.mockReturnValue({
    config: { environment: 'production' },
  });
  dependencies.resolveBlobConfig.mockReturnValue({ environment: 'production' });
});

describe('Workshop authoring readiness composition', () => {
  it('probes the database and exact private Registry pointer', async () => {
    await expect(probeWorkshopAuthoringReadiness(environment))
      .resolves.toBeUndefined();

    expect(dependencies.withWorkshopDb)
      .toHaveBeenCalledExactlyOnceWith(expect.any(Function), environment);
    expect(dependencies.databaseExecute).toHaveBeenCalledOnce();
    expect(dependencies.resolveBlobConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.createVercelBlobPlatform)
      .toHaveBeenCalledExactlyOnceWith({ environment: 'production' });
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
  it('validates production config before probing Registry, database, and Redis', async () => {
    await expect(probeWorkshopDownloadsReadiness(environment))
      .resolves.toBeUndefined();

    expect(dependencies.parseAuthSessionRuntimeConfigSchema)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.parseAuthOriginRuntimeConfigSchema)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.parseApplauseRuntimeConfigSchema)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.resolveBlobConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.probeRegistry)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.withWorkshopDb)
      .toHaveBeenCalledExactlyOnceWith(expect.any(Function), environment);
    expect(dependencies.readArtifactRedisConfig)
      .toHaveBeenCalledExactlyOnceWith(environment);
    expect(dependencies.probeArtifactRedis)
      .toHaveBeenCalledExactlyOnceWith({ environment: 'production' });
  });

  it('fails before any provider probe when configuration is not production', async () => {
    dependencies.parseAuthSessionRuntimeConfigSchema.mockReturnValueOnce({
      config: { environment: 'preview' },
    });

    await expect(probeWorkshopDownloadsReadiness(environment))
      .rejects.toThrow('Workshop download configuration is unavailable');

    expect(dependencies.probeRegistry).not.toHaveBeenCalled();
    expect(dependencies.withWorkshopDb).not.toHaveBeenCalled();
    expect(dependencies.probeArtifactRedis).not.toHaveBeenCalled();
  });
});
