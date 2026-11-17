import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { createWorkshopDatabaseExecutor } from './executor';

const environment = Object.freeze({ DAOYUAN_ENVIRONMENT: 'preview' });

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
    }, environment)).resolves.toBe('ok');
    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('closes after an operation failure', async () => {
    const close = vi.fn<() => Promise<void>>().mockResolvedValue();
    const execute = createWorkshopDatabaseExecutor(() => ({
      db: {} as WorkshopDatabase,
      close,
    }));

    const failure = new Error('operation failed');
    await expect(execute(async () => {
      throw failure;
    }, environment)).rejects.toBe(failure);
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
});
