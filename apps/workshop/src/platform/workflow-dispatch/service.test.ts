import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopWorkflowDispatchProvider,
  WorkshopWorkflowDispatchWork,
} from './contract';
import type {
  WorkshopWorkflowDispatchClaim,
  WorkshopWorkflowDispatchPersistence,
  WorkshopWorkflowDispatchReconciliation,
} from './persistence';
import { createWorkshopWorkflowDispatchService } from './service';

type Transaction = Readonly<{ id: number }>;

const transaction = Object.freeze({ id: 1 });
const now = new Date('2026-08-13T12:00:00.000Z');
const validationWork = Object.freeze({
  kind: 'validation' as const,
  validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37301',
});
const publicationWork = Object.freeze({
  kind: 'publication' as const,
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37302',
  attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37303',
});

function claim(
  work: WorkshopWorkflowDispatchWork,
  leaseToken: string,
  dispatchAttemptCount = 1,
): WorkshopWorkflowDispatchClaim {
  return Object.freeze({
    work,
    leaseToken,
    dispatchAttemptCount,
    createdAt: new Date(now.getTime() - 30_000),
    deadlineAt: work.kind === 'validation'
      ? new Date(now.getTime() + 150_000)
      : null,
  });
}

function reconciliation(
  work: WorkshopWorkflowDispatchWork,
  workflowRunId: string,
): WorkshopWorkflowDispatchReconciliation {
  return Object.freeze({
    work,
    workflowRunId,
    dispatchAttemptCount: 1,
    acknowledgedAt: new Date(now.getTime() - 90_000),
    deadlineAt: work.kind === 'validation'
      ? new Date(now.getTime() + 90_000)
      : null,
  });
}

function createPersistence(
  overrides: Partial<WorkshopWorkflowDispatchPersistence<Transaction>> = {},
): WorkshopWorkflowDispatchPersistence<Transaction> {
  return {
    claimValidation: async () => [],
    claimPublication: async () => [],
    acknowledge: async () => ({ status: 'acknowledged' }),
    retry: async () => true,
    failValidation: async () => true,
    failPublication: async () => true,
    readReconciliationCandidates: async () => [],
    rescheduleAcknowledged: async () => true,
    readBacklog: async () => ({
      oldestDueAgeSeconds: 0,
      oldestAcknowledgedUnclaimedAgeSeconds: 0,
      hasMore: false,
    }),
    ...overrides,
  };
}

function createProvider(
  overrides: Partial<WorkshopWorkflowDispatchProvider> = {},
): WorkshopWorkflowDispatchProvider {
  return {
    start: async (work) => ({ workflowRunId: `workflow:${work.kind}` }),
    readStatus: async () => 'running',
    ...overrides,
  };
}

function createService(
  persistence: WorkshopWorkflowDispatchPersistence<Transaction>,
  provider: WorkshopWorkflowDispatchProvider,
) {
  return createWorkshopWorkflowDispatchService({
    persistence,
    provider,
    runTransaction: (operation) => operation(transaction),
    random: () => 0,
    now: () => now,
  });
}

describe('Workshop durable Workflow dispatch', () => {
  it('recovers committed work when the request exits before its dispatch fast path', async () => {
    let available = true;
    const start = vi.fn<WorkshopWorkflowDispatchProvider['start']>(
      async () => ({ workflowRunId: 'workflow:validation:committed' }),
    );
    const acknowledge = vi.fn<
      WorkshopWorkflowDispatchPersistence<Transaction>['acknowledge']
    >(async () => ({ status: 'acknowledged' }));
    const persistence = createPersistence({
      claimValidation: async () => {
        if (!available) return [];
        available = false;
        return [claim(validationWork, 'lease:committed')];
      },
      acknowledge,
    });

    await expect(createService(persistence, createProvider({ start })).runMaintenance(2))
      .resolves.toMatchObject({ claimed: 1, dispatched: 1, retried: 0 });
    expect(start).toHaveBeenCalledWith(validationWork);
    expect(acknowledge).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ leaseToken: 'lease:committed' }),
      'workflow:validation:committed',
    );
  });

  it('retries a deterministic provider start after the first acknowledgement is lost', async () => {
    const claims = [
      claim(validationWork, 'lease:first'),
      claim(validationWork, 'lease:takeover', 2),
    ];
    const start = vi.fn<WorkshopWorkflowDispatchProvider['start']>(
      async () => ({ workflowRunId: 'workflow:validation:deterministic' }),
    );
    let acknowledgementAttempt = 0;
    const acknowledge = vi.fn<
      WorkshopWorkflowDispatchPersistence<Transaction>['acknowledge']
    >(async () => {
      acknowledgementAttempt += 1;
      if (acknowledgementAttempt === 1) {
        throw new Error('injected acknowledgement transaction loss');
      }
      return { status: 'acknowledged' };
    });
    const persistence = createPersistence({
      claimValidation: async () => {
        const next = claims.shift();
        return next ? [next] : [];
      },
      acknowledge,
    });
    const service = createService(persistence, createProvider({ start }));

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationWork.validationRunId,
    })).rejects.toThrow('injected acknowledgement transaction loss');
    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationWork.validationRunId,
    })).resolves.toEqual({ claimed: true, acknowledged: true });
    expect(start).toHaveBeenCalledTimes(2);
    expect(start.mock.results.map(({ value }) => value)).toHaveLength(2);
    expect(acknowledge.mock.calls[1]?.[1]).toMatchObject({
      leaseToken: 'lease:takeover',
      dispatchAttemptCount: 2,
    });
  });

  it('lets two maintenance workers compete without dispatching the same claim twice', async () => {
    let available = true;
    const start = vi.fn<WorkshopWorkflowDispatchProvider['start']>(
      async () => ({ workflowRunId: 'workflow:publication:winner' }),
    );
    const persistence = createPersistence({
      claimValidation: async () => [],
      claimPublication: async () => {
        if (!available) return [];
        available = false;
        return [claim(publicationWork, 'lease:winner')];
      },
    });
    const provider = createProvider({ start });

    const executions = await Promise.all([
      createService(persistence, provider).runMaintenance(1),
      createService(persistence, provider).runMaintenance(1),
    ]);

    expect(executions.reduce((total, result) => total + result.claimed, 0)).toBe(1);
    expect(executions.reduce((total, result) => total + result.dispatched, 0)).toBe(1);
    expect(start).toHaveBeenCalledOnce();
  });

  it('persists a retryable provider failure and succeeds on a later wakeup', async () => {
    const claims = [
      claim(publicationWork, 'lease:failure'),
      claim(publicationWork, 'lease:retry', 2),
    ];
    let startAttempt = 0;
    const provider = createProvider({
      start: async () => {
        startAttempt += 1;
        if (startAttempt === 1) throw new Error('provider unavailable');
        return { workflowRunId: 'workflow:publication:recovered' };
      },
    });
    const retry = vi.fn<WorkshopWorkflowDispatchPersistence<Transaction>['retry']>(
      async () => true,
    );
    const persistence = createPersistence({
      claimPublication: async () => {
        const next = claims.shift();
        return next ? [next] : [];
      },
      retry,
    });
    const service = createService(persistence, provider);

    await expect(service.runMaintenance(1)).resolves.toMatchObject({
      claimed: 1,
      dispatched: 0,
      retried: 1,
    });
    expect(retry).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ leaseToken: 'lease:failure' }),
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
      1,
    );
    await expect(service.runMaintenance(1)).resolves.toMatchObject({
      claimed: 1,
      dispatched: 1,
      retried: 0,
    });
  });

  it('reconciles an acknowledged terminal provider run and still serves fresh work', async () => {
    const candidate = reconciliation(validationWork, 'workflow:validation:orphaned');
    const rescheduleAcknowledged = vi.fn<
      WorkshopWorkflowDispatchPersistence<Transaction>['rescheduleAcknowledged']
    >(async () => true);
    const persistence = createPersistence({
      readReconciliationCandidates: async (_transaction, limit) => (
        limit > 0 ? [candidate] : []
      ),
      rescheduleAcknowledged,
      claimValidation: async () => [claim(validationWork, 'lease:fresh')],
      claimPublication: async () => [claim(publicationWork, 'lease:publication')],
    });
    const provider = createProvider({ readStatus: async () => 'completed' });

    await expect(createService(persistence, provider).runMaintenance(4))
      .resolves.toMatchObject({
        claimed: 2,
        dispatched: 2,
        reconciled: 1,
        retried: 1,
      });
    expect(rescheduleAcknowledged).toHaveBeenCalledWith(
      transaction,
      candidate,
      {
        code: 'provider_run_completed_before_claim',
        classification: 'provider_reconciliation',
        retryable: true,
      },
      2,
    );
  });

  it('fails terminal provider contract errors instead of retrying forever', async () => {
    const failure = vi.fn<
      WorkshopWorkflowDispatchPersistence<Transaction>['failValidation']
    >(async () => true);
    const persistence = createPersistence({
      claimValidation: async () => [claim(validationWork, 'lease:invalid-provider')],
      failValidation: failure,
    });
    const provider = createProvider({ start: async () => ({ workflowRunId: ' ' }) });

    await expect(createService(persistence, provider).runMaintenance(1))
      .resolves.toMatchObject({ claimed: 1, failed: 1, retried: 0 });
    expect(failure).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ leaseToken: 'lease:invalid-provider' }),
      {
        code: 'provider_contract_invalid',
        classification: 'terminal_contract',
        retryable: false,
      },
    );
  });

  it('reports stale due and acknowledged backlogs as unavailable', async () => {
    const persistence = createPersistence({
      readBacklog: async () => ({
        oldestDueAgeSeconds: 121,
        oldestAcknowledgedUnclaimedAgeSeconds: 0,
        hasMore: true,
      }),
    });

    await expect(createService(persistence, createProvider()).assertReady())
      .rejects.toThrow('Workshop workflow dispatch backlog is stale');
  });
});
