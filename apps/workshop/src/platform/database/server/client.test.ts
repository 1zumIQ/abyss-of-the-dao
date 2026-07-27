import { Pool, type PoolConfig } from '@neondatabase/serverless';
import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabase } from './client';
import {
  createReusableWorkshopDatabaseSessionFactory,
  createWorkshopNeonSessionFactory,
  createWorkshopDatabaseExecutor,
  WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS,
} from './client';
import type { WorkshopRuntimeDatabaseConfig } from './runtime-config';

const previewUrl = 'postgresql://preview:secret@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';
const rotatedPreviewUrl =
  'postgresql://preview:rotated@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';
const productionUrl =
  'postgresql://production:secret@ep-production-pooler.us-east-1.aws.neon.tech/workshop';

describe('Workshop database executor', () => {
  it('uses the reviewed bounded runtime Pool options', async () => {
    const createPool = vi.fn((config: PoolConfig) => new Pool(config));
    const openSession = createWorkshopNeonSessionFactory(createPool);

    const session = openSession({
      connectionString: previewUrl,
      environment: 'preview',
    });

    expect(WORKSHOP_RUNTIME_DATABASE_POOL_MAX_CONNECTIONS).toBe(4);
    expect(createPool).toHaveBeenCalledOnce();
    expect(createPool).toHaveBeenCalledWith({
      connectionString: previewUrl,
      connectionTimeoutMillis: 5_000,
      idleTimeoutMillis: 5_000,
      max: 4,
    });
    await session.close();
  });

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

  it('does not open a session when configuration is absent', async () => {
    const open = vi.fn(() => ({
      db: {} as WorkshopDatabase,
      close: vi.fn<() => Promise<void>>().mockResolvedValue(),
    }));
    const execute = createWorkshopDatabaseExecutor(open);

    await expect(execute(async () => undefined, {})).rejects.toMatchObject({
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
    });
    expect(open).not.toHaveBeenCalled();
  });
});

describe('Reusable Workshop database sessions', () => {
  it('reuses only an exact database configuration and isolates environments', async () => {
    const previewDatabase = { environment: 'preview' } as unknown as WorkshopDatabase;
    const productionDatabase = { environment: 'production' } as unknown as WorkshopDatabase;
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const open = vi.fn((config: WorkshopRuntimeDatabaseConfig) => ({
      db: config.environment === 'production' ? productionDatabase : previewDatabase,
      close,
    }));
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
    const open = vi.fn((config: WorkshopRuntimeDatabaseConfig) => {
      if (config.connectionString === rotatedPreviewUrl) {
        throw new Error('pool initialization failed');
      }
      return { db: database, close };
    });
    const execute = createWorkshopDatabaseExecutor(
      createReusableWorkshopDatabaseSessionFactory(open),
    );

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
