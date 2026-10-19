import { describe, expect, it, vi } from 'vitest';

import { withPostgresPoolClient } from './postgres-pool-session';

describe('PostgreSQL pool session lifecycle', () => {
  it('returns the operation result and closes the pool', async () => {
    const release = vi.fn();
    const end = vi.fn().mockResolvedValue(undefined);

    await expect(withPostgresPoolClient({
      connect: vi.fn().mockResolvedValue({ release }),
      end,
    }, async () => 'verified')).resolves.toBe('verified');
    expect(release).toHaveBeenCalledWith(false);
    expect(end).toHaveBeenCalledOnce();
  });

  it('preserves an operation failure together with all cleanup failures', async () => {
    const operationError = new Error('operation failed');
    const releaseError = new Error('release failed');
    const endError = new Error('end failed');

    const failure = await withPostgresPoolClient({
      connect: vi.fn().mockResolvedValue({
        release: vi.fn(() => { throw releaseError; }),
      }),
      end: vi.fn().mockRejectedValue(endError),
    }, () => Promise.reject(operationError)).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(AggregateError);
    expect((failure as AggregateError).errors).toEqual([
      operationError,
      releaseError,
      endError,
    ]);
  });

  it('still closes a pool when connecting fails', async () => {
    const connectionError = new Error('connect failed');
    const end = vi.fn().mockResolvedValue(undefined);

    await expect(withPostgresPoolClient({
      connect: vi.fn().mockRejectedValue(connectionError),
      end,
    }, async () => undefined)).rejects.toBe(connectionError);
    expect(end).toHaveBeenCalledOnce();
  });
});
