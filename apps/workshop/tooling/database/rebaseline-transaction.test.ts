import { describe, expect, it, vi } from 'vitest';

import { WorkshopRebaselineError } from './rebaseline-errors';
import {
  withWorkshopRebaselineRollback,
  withWorkshopRebaselineTransaction,
} from './rebaseline-transaction';

describe('Workshop rebaseline transaction lifecycle', () => {
  it('commits a successful operation', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });

    await expect(withWorkshopRebaselineTransaction(
      { query },
      { code: 'CONTROL_CREATE_FAILED' },
      async () => 'created',
    )).resolves.toBe('created');
    expect(query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'COMMIT']);
  });

  it('retains both the operation and rollback failures', async () => {
    const operationError = new Error('operation failed');
    const rollbackError = Object.assign(new Error('rollback failed'), {
      code: '57P01',
    });
    const query = vi.fn()
      .mockResolvedValueOnce({ rows: [] })
      .mockRejectedValueOnce(rollbackError);

    const failure = await withWorkshopRebaselineTransaction(
      { query },
      { code: 'CONTROL_CREATE_FAILED', mutationPerformed: true },
      () => Promise.reject(operationError),
    ).catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(WorkshopRebaselineError);
    expect(failure).toMatchObject({
      code: 'CONTROL_CREATE_FAILED',
      causeCodes: [
        'UNCLASSIFIED_OPERATION_CAUSE',
        'PROVIDER_57P01',
      ],
      mutationPerformed: true,
    });
    expect((failure as Error).cause).toBeInstanceOf(AggregateError);
  });

  it('always rolls back a successful probe', async () => {
    const query = vi.fn().mockResolvedValue({ rows: [] });

    await expect(withWorkshopRebaselineRollback(
      { query },
      { code: 'WRITE_GUARD_PROBE_FAILED' },
      async () => true,
    )).resolves.toBe(true);
    expect(query.mock.calls.map(([sql]) => sql)).toEqual(['BEGIN', 'ROLLBACK']);
  });
});
