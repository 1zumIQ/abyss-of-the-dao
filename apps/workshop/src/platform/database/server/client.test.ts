import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabase } from './client';
import { readWorkshopFailurePhase } from '@/platform/observability/server/failure-phase';
import {
  createWorkshopDatabaseExecutor,
} from './client';
import {
  createReusableWorkshopDatabaseSessionFactory,
  resolveWorkshopDatabaseCacheNamespace,
  WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS,
} from '#workshop/provider/database';
import {
  resolveVercelWorkshopDatabaseConnectionConfig,
  type VercelWorkshopDatabaseConnectionConfig,
} from '#workshop/provider/database-config';

const previewUrl = 'postgresql://preview:secret@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';
const rotatedPreviewUrl =
  'postgresql://preview:rotated@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';
const productionUrl =
  'postgresql://production:secret@ep-production-pooler.us-east-1.aws.neon.tech/workshop';

function createVercelDatabaseExecutor(
  openSession: Parameters<typeof createReusableWorkshopDatabaseSessionFactory>[0],
) {
  const acquireSession = createReusableWorkshopDatabaseSessionFactory(openSession);
  return createWorkshopDatabaseExecutor((environment = process.env) => (
    acquireSession(resolveVercelWorkshopDatabaseConnectionConfig(environment))
  ));
}

describe('Workshop database executor', () => {
  it('opens lazily on invocation and always closes after success', async () => {
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const database = {} as WorkshopDatabase;
    const open = vi.fn(() => ({ db: database, close }));
    const execute = createWorkshopDatabaseExecutor(open);

    expect(open).not.toHaveBeenCalled();
    await expect(execute(async (received) => {
      expect(received).toBe(database);
      return 'ok';
    }, { STORAGE_PREVIEW_DATABASE_URL: previewUrl })).resolves.toBe('ok');
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes after an operation failure', async () => {
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const execute = createWorkshopDatabaseExecutor(() => ({
      db: {} as WorkshopDatabase,
      close,
    }));

    await expect(execute(async () => {
      throw new Error('operation failed');
    }, { STORAGE_PREVIEW_DATABASE_URL: previewUrl })).rejects.toThrow('operation failed');
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('distinguishes a failed session open from a failed close without replacing errors', async () => {
    const opening = Object.assign(new Error('private connection target'), { code: 'ECONNREFUSED' });
    const failedOpen = createWorkshopDatabaseExecutor(() => { throw opening; });
    await expect(failedOpen(async () => undefined)).rejects.toBe(opening);
    expect(readWorkshopFailurePhase(opening)).toMatchObject({
      phase: 'database_connect', classification: 'network_connection',
    });

    const closing = new Error('private close detail');
    const failedClose = createWorkshopDatabaseExecutor(() => ({
      db: {} as WorkshopDatabase,
      close: async () => { throw closing; },
    }));
    await expect(failedClose(async () => 'committed result')).rejects.toBe(closing);
    expect(readWorkshopFailurePhase(closing)).toMatchObject({
      phase: 'database_close', classification: 'unknown',
    });
  });

  it('does not open a session when configuration is absent', async () => {
    const open = vi.fn(() => ({
      db: {} as WorkshopDatabase,
      close: vi.fn<() => Promise<void>>().mockResolvedValue(),
    }));
    const execute = createVercelDatabaseExecutor(open);

    await expect(execute(async () => undefined, {})).rejects.toMatchObject({
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
    });
    expect(open).not.toHaveBeenCalled();
  });
});

describe('Reusable Workshop database sessions', () => {
  it('scopes catalog reuse to the actual environment and connection binding', () => {
    const preview = resolveWorkshopDatabaseCacheNamespace({
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    });
    const rotated = resolveWorkshopDatabaseCacheNamespace({
      STORAGE_PREVIEW_DATABASE_URL: rotatedPreviewUrl,
    });
    const production = resolveWorkshopDatabaseCacheNamespace({
      STORAGE_PROD_DATABASE_URL: productionUrl, VERCEL_ENV: 'production',
    });

    expect(preview).toMatch(/^[a-f0-9]{64}$/u);
    expect(rotated).not.toBe(preview);
    expect(production).not.toBe(preview);
    expect(resolveWorkshopDatabaseCacheNamespace({
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).toBe(preview);
  });

  it('reuses only an exact database configuration and isolates environments', async () => {
    const previewDatabase = { environment: 'preview' } as unknown as WorkshopDatabase;
    const productionDatabase = { environment: 'production' } as unknown as WorkshopDatabase;
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const open = vi.fn((config: VercelWorkshopDatabaseConnectionConfig) => ({
      db: config.environment === 'production' ? productionDatabase : previewDatabase,
      close,
    }));
    const execute = createVercelDatabaseExecutor(open);

    const previewResults = await Promise.all(Array.from({ length: 32 }, () => (
      execute(async (database) => database, {
        STORAGE_PREVIEW_DATABASE_URL: previewUrl,
      })
    )));
    expect(previewResults).toEqual(Array.from({ length: 32 }, () => previewDatabase));
    await expect(execute(async (database) => database, {
      STORAGE_PROD_DATABASE_URL: productionUrl,
      VERCEL_ENV: 'production',
    })).resolves.toBe(productionDatabase);

    expect(open).toHaveBeenCalledTimes(2);
    expect(open).toHaveBeenNthCalledWith(1, {
      connectionString: previewUrl,
      environment: 'preview',
    });
    expect(open).toHaveBeenNthCalledWith(2, {
      connectionString: productionUrl,
      environment: 'production',
    });
    expect(close).not.toHaveBeenCalled();
  });

  it('does not serialize concurrent request leases below the Pool budget', async () => {
    let activeOperations = 0;
    let peakActiveOperations = 0;
    let releaseOperations: (() => void) | undefined;
    let signalAllOperationsStarted: (() => void) | undefined;
    const allOperationsStarted = new Promise<void>((resolve) => {
      signalAllOperationsStarted = resolve;
    });
    const operationsReleased = new Promise<void>((resolve) => {
      releaseOperations = resolve;
    });
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const open = vi.fn(() => ({ db: {} as WorkshopDatabase, close }));
    const execute = createVercelDatabaseExecutor(open);

    const operations = Array.from(
      { length: WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS },
      () => execute(async () => {
        activeOperations += 1;
        peakActiveOperations = Math.max(peakActiveOperations, activeOperations);
        if (activeOperations === WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS) {
          signalAllOperationsStarted?.();
        }
        await operationsReleased;
        activeOperations -= 1;
      }, { STORAGE_PREVIEW_DATABASE_URL: previewUrl }),
    );

    await allOperationsStarted;
    expect(peakActiveOperations).toBe(WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS);
    expect(open).toHaveBeenCalledOnce();
    expect(close).not.toHaveBeenCalled();

    releaseOperations?.();
    await Promise.all(operations);
  });

  it('retires a rotated configuration after its final in-flight lease', async () => {
    let releaseFirstOperation: (() => void) | undefined;
    let signalFirstOperationStarted: (() => void) | undefined;
    const firstOperationStarted = new Promise<void>((resolve) => {
      signalFirstOperationStarted = resolve;
    });
    const firstOperationReleased = new Promise<void>((resolve) => {
      releaseFirstOperation = resolve;
    });
    const closes = [
      vi.fn<() => Promise<void>>().mockResolvedValue(),
      vi.fn<() => Promise<void>>().mockResolvedValue(),
    ];
    const databases = [{ generation: 1 }, { generation: 2 }] as unknown as WorkshopDatabase[];
    let openIndex = 0;
    const open = vi.fn(() => {
      const index = openIndex;
      openIndex += 1;
      return { db: databases[index], close: closes[index] };
    });
    const execute = createVercelDatabaseExecutor(open);

    const firstOperation = execute(async (database) => {
      expect(database).toBe(databases[0]);
      signalFirstOperationStarted?.();
      await firstOperationReleased;
      return 'first';
    }, { STORAGE_PREVIEW_DATABASE_URL: previewUrl });
    await firstOperationStarted;

    await expect(execute(async (database) => {
      expect(database).toBe(databases[1]);
      return 'second';
    }, { STORAGE_PREVIEW_DATABASE_URL: rotatedPreviewUrl })).resolves.toBe('second');
    expect(closes[0]).not.toHaveBeenCalled();
    expect(closes[1]).not.toHaveBeenCalled();

    releaseFirstOperation?.();
    await expect(firstOperation).resolves.toBe('first');
    expect(closes[0]).toHaveBeenCalledTimes(1);
    expect(closes[1]).not.toHaveBeenCalled();
  });

  it('invalidates a failed pool and rebuilds it for the next operation', async () => {
    const fatalListeners: Array<() => void> = [];
    const removeFatalListeners = [
      vi.fn<() => void>(),
      vi.fn<() => void>(),
    ];
    const closes = [
      vi.fn<() => Promise<void>>().mockResolvedValue(),
      vi.fn<() => Promise<void>>().mockResolvedValue(),
    ];
    const databases = [{ generation: 1 }, { generation: 2 }] as unknown as WorkshopDatabase[];
    let openIndex = 0;
    const open = vi.fn(() => {
      const index = openIndex;
      openIndex += 1;
      return {
        db: databases[index],
        close: closes[index],
        onFatal: (listener: () => void) => {
          fatalListeners[index] = listener;
          return removeFatalListeners[index];
        },
      };
    });
    const execute = createVercelDatabaseExecutor(open);

    await expect(execute(async (database) => database, {
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).resolves.toBe(databases[0]);
    fatalListeners[0]?.();
    await vi.waitFor(() => {
      expect(closes[0]).toHaveBeenCalledTimes(1);
    });

    await expect(execute(async (database) => database, {
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).resolves.toBe(databases[1]);
    expect(open).toHaveBeenCalledTimes(2);
    expect(removeFatalListeners[0]).toHaveBeenCalledTimes(1);
    expect(closes[1]).not.toHaveBeenCalled();
  });

  it('releases a lease after an operation failure without discarding a healthy pool', async () => {
    const operationError = new Error('operation failed');
    const closes = [
      vi.fn<() => Promise<void>>().mockResolvedValue(),
      vi.fn<() => Promise<void>>().mockResolvedValue(),
    ];
    let openIndex = 0;
    const open = vi.fn(() => {
      const index = openIndex;
      openIndex += 1;
      return { db: {} as WorkshopDatabase, close: closes[index] };
    });
    const execute = createVercelDatabaseExecutor(open);

    await expect(execute(async () => {
      throw operationError;
    }, { STORAGE_PREVIEW_DATABASE_URL: previewUrl })).rejects.toBe(operationError);
    await expect(execute(async () => 'reused', {
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).resolves.toBe('reused');
    expect(open).toHaveBeenCalledTimes(1);

    await expect(execute(async () => 'rotated', {
      STORAGE_PREVIEW_DATABASE_URL: rotatedPreviewUrl,
    })).resolves.toBe('rotated');
    await vi.waitFor(() => {
      expect(closes[0]).toHaveBeenCalledTimes(1);
    });
    expect(closes[1]).not.toHaveBeenCalled();
  });

  it('keeps the current exact pool when opening a rotated configuration fails', async () => {
    const database = {} as WorkshopDatabase;
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const open = vi.fn((config: VercelWorkshopDatabaseConnectionConfig) => {
      if (config.connectionString === rotatedPreviewUrl) {
        throw new Error('pool initialization failed');
      }
      return { db: database, close };
    });
    const execute = createVercelDatabaseExecutor(open);

    await expect(execute(async (received) => received, {
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).resolves.toBe(database);
    await expect(execute(async () => undefined, {
      STORAGE_PREVIEW_DATABASE_URL: rotatedPreviewUrl,
    })).rejects.toThrow('pool initialization failed');
    await expect(execute(async (received) => received, {
      STORAGE_PREVIEW_DATABASE_URL: previewUrl,
    })).resolves.toBe(database);

    expect(open).toHaveBeenCalledTimes(2);
    expect(close).not.toHaveBeenCalled();
  });
});
