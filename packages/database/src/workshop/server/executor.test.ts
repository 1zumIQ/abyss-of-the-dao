import { describe, expect, it, vi } from 'vitest';

import { WorkshopDatabaseConfigurationError, type WorkshopDatabase } from '@daoyuan/database/workshop/contract';
import { isUpstreamWorkshopFailure, readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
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

  it.each([
    ['a socket the runtime severed', new TypeError('This socket has been closed.'), 'database_connection', 'WORKSHOP_DATABASE_CONNECT_FAILED'],
    ['a refused connection', Object.assign(new Error('private connection target'), { code: 'ECONNREFUSED' }), 'network_connection', 'ECONNREFUSED'],
  ])('names %s as a database connect outage and keeps the driver error', async (_name, opening, classification, code) => {
    const failedOpen = createWorkshopDatabaseExecutor(() => { throw opening; });
    const failure: unknown = await failedOpen(async () => undefined).catch((error: unknown) => error);

    expect(failure).toMatchObject({ component: 'database', reason: 'connect-failed', cause: opening });
    expect(readWorkshopFailurePhase(failure)).toMatchObject({ phase: 'database_connect', classification, code });
    expect(isUpstreamWorkshopFailure(failure)).toBe(true);
  });

  it('leaves an invalid configuration as its own error', async () => {
    const invalid = new WorkshopDatabaseConfigurationError('preview', 'WORKSHOP_DATABASE');
    const failedOpen = createWorkshopDatabaseExecutor(() => { throw invalid; });

    await expect(failedOpen(async () => undefined)).rejects.toBe(invalid);
    expect(isUpstreamWorkshopFailure(invalid)).toBe(false);
  });

  it('keeps a failed close as raised', async () => {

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
