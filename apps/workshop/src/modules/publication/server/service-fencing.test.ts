import { describe, expect, it, jest } from '@jest/globals';

import type {
  PublicationFence,
  WorkshopPublicationPersistence,
  WorkshopPublicationTransactionRunner,
} from './persistence';
import { WorkshopPublicationError } from './errors';
import { runFencedPublicationPersistenceOperation } from './service';

const transaction = Object.freeze({ id: 'transaction' });
const fence: PublicationFence = Object.freeze({
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37102',
  generation: 2,
  workflowRunId: 'run-current',
});

const lease = Object.freeze({
  ...fence,
  acquiredAt: '2026-07-19T00:00:00.000Z',
  renewedAt: '2026-07-19T00:05:00.000Z',
  expiresAt: '2026-07-19T00:15:00.000Z',
});

function transactionRunner(events: string[]): WorkshopPublicationTransactionRunner<
  typeof transaction
> {
  return async (operation) => {
    events.push('begin');
    try {
      const value = await operation(transaction);
      events.push('commit');
      return value;
    } catch (error) {
      events.push('rollback');
      throw error;
    }
  };
}

describe('publication fenced persistence operation', () => {
  it('renews and mutates in order within the same transaction', async () => {
    const events: string[] = [];
    const renewLease: WorkshopPublicationPersistence<
      typeof transaction
    >['renewLease'] = async (receivedTransaction, receivedFence) => {
      expect(receivedTransaction).toBe(transaction);
      expect(receivedFence).toEqual(fence);
      events.push('renew');
      return { ok: true, value: lease };
    };
    const operation = jest.fn(async (receivedTransaction: typeof transaction) => {
      expect(receivedTransaction).toBe(transaction);
      events.push('mutate');
      return { ok: true as const, value: 'persisted' };
    });

    await expect(runFencedPublicationPersistenceOperation({
      persistence: { renewLease },
      runTransaction: transactionRunner(events),
      fence,
      operation,
    })).resolves.toBe('persisted');
    expect(events).toEqual(['begin', 'renew', 'mutate', 'commit']);
  });

  it('does not mutate after the fence is lost', async () => {
    const events: string[] = [];
    const operation = jest.fn(async (_receivedTransaction: typeof transaction) => ({
      ok: true as const,
      value: 'must-not-run',
    }));

    await expect(runFencedPublicationPersistenceOperation({
      persistence: {
        renewLease: async () => {
          events.push('renew');
          return { ok: false, code: 'fence_lost' };
        },
      },
      runTransaction: transactionRunner(events),
      fence,
      operation,
    })).rejects.toEqual(expect.objectContaining({
      code: 'PUBLICATION_FENCE_LOST',
    }));
    expect(operation).not.toHaveBeenCalled();
    expect(events).toEqual(['begin', 'renew', 'rollback']);
  });

  it('rolls back the renewal when the fenced mutation fails', async () => {
    const events: string[] = [];

    await expect(runFencedPublicationPersistenceOperation({
      persistence: {
        renewLease: async () => {
          events.push('renew');
          return { ok: true, value: lease };
        },
      },
      runTransaction: transactionRunner(events),
      fence,
      operation: async () => {
        events.push('mutate');
        return { ok: false, code: 'object_conflict' };
      },
    })).rejects.toBeInstanceOf(WorkshopPublicationError);
    expect(events).toEqual(['begin', 'renew', 'mutate', 'rollback']);
  });
});
