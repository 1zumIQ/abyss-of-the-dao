import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopDatabase } from './client';
import { createWorkshopDatabaseExecutor } from './client';

const previewUrl = 'postgresql://preview:secret@ep-preview-pooler.us-east-1.aws.neon.tech/workshop';

describe('Workshop database executor', () => {
  it('opens lazily on invocation and always closes after success', async () => {
    const close = jest.fn<() => Promise<void>>().mockResolvedValue();
    const database = {} as WorkshopDatabase;
    const open = jest.fn(() => ({ db: database, close }));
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
    const close = jest.fn<() => Promise<void>>().mockResolvedValue();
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
    const open = jest.fn(() => ({
      db: {} as WorkshopDatabase,
      close: jest.fn<() => Promise<void>>().mockResolvedValue(),
    }));
    const execute = createWorkshopDatabaseExecutor(open);

    await expect(execute(async () => undefined, {})).rejects.toMatchObject({
      code: 'WORKSHOP_DATABASE_CONFIGURATION_INVALID',
    });
    expect(open).not.toHaveBeenCalled();
  });
});
