import { afterEach, describe, expect, it, vi } from 'vitest';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import type {
  WorkshopWorkflowDispatchProvider,
} from './contract';
import type {
  WorkshopWorkflowDispatchClaim,
  WorkshopWorkflowDispatchPersistence,
} from './persistence';
import { createWorkshopWorkflowDispatchService } from './service';
import { WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS } from './policy';

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.useRealTimers();
});

type TestTransaction = Readonly<{ active: true }>;

const transaction = Object.freeze({ active: true as const });
const validationClaim: WorkshopWorkflowDispatchClaim = Object.freeze({
  work: Object.freeze({
    kind: 'validation' as const,
    validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37110',
    dispatchId: '019b1022-8a8e-7a86-96e8-3d458ac37111',
  }),
  leaseToken: '019b1022-8a8e-7a86-96e8-3d458ac37115',
  dispatchAttemptCount: 2,
  expectedWorkflowRunId: null,
  deadlineAt: new Date('2030-01-01T00:03:00.000Z'),
});
const publicationClaim: WorkshopWorkflowDispatchClaim = Object.freeze({
  work: Object.freeze({
    kind: 'publication' as const,
    releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37112',
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37113',
  }),
  leaseToken: '019b1022-8a8e-7a86-96e8-3d458ac37114',
  dispatchAttemptCount: 1,
  expectedWorkflowRunId: null,
  deadlineAt: null,
});

const scriptReviewClaim: WorkshopWorkflowDispatchClaim = Object.freeze({
  work: Object.freeze({
    kind: 'script_review' as const,
    submissionId: '019b1022-8a8e-7a86-96e8-3d458ac37116',
    attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37117',
  }),
  leaseToken: '019b1022-8a8e-7a86-96e8-3d458ac37118',
  dispatchAttemptCount: 1,
  expectedWorkflowRunId: null,
  deadlineAt: null,
});
const scriptReviewAttemptId = scriptReviewClaim.work.kind === 'script_review'
  ? scriptReviewClaim.work.attemptId
  : '';

function createPersistence(
  overrides: Partial<WorkshopWorkflowDispatchPersistence<TestTransaction>> = {},
): WorkshopWorkflowDispatchPersistence<TestTransaction> {
  return {
    claimValidation: vi.fn(async () => validationClaim),
    claimPublication: vi.fn(async () => null),
    acknowledgeValidation: vi.fn(async () => ({ status: 'acknowledged' as const })),
    acknowledgePublication: vi.fn(async () => ({ status: 'acknowledged' as const })),
    failValidation: vi.fn(async () => true),
    failPublication: vi.fn(async () => true),
    claimScriptReview: vi.fn(async () => null),
    acknowledgeScriptReview: vi.fn(async () => ({ status: 'acknowledged' as const })),
    failScriptReview: vi.fn(async () => true),
    ...overrides,
  };
}

function createService(
  persistence: WorkshopWorkflowDispatchPersistence<TestTransaction>,
  provider: WorkshopWorkflowDispatchProvider,
  environment?: string,
) {
  return createWorkshopWorkflowDispatchService({
    environment,
    persistence,
    provider,
    runTransaction: async (operation) => operation(transaction),
    now: () => new Date('2030-01-01T00:00:00.000Z'),
  });
}

describe('Workshop explicit Workflow dispatch', () => {
  it('fails a Development publication before starting a local Workflow', async () => {
    const persistence = createPersistence({
      claimPublication: async () => publicationClaim,
    });
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => ({ workflowRunId: 'workflow:publication:1' })),
    };
    const service = createService(persistence, provider, 'development');

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: publicationClaim.work.kind === 'publication'
        ? publicationClaim.work.releasePublicationId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    expect(provider.start).not.toHaveBeenCalled();
    expect(persistence.failPublication).toHaveBeenCalledWith(
      transaction,
      publicationClaim,
      {
        code: 'development_publication_unsupported',
        classification: 'terminal_environment',
        retryable: false,
      },
    );
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
  });

  it('still starts validation Workflows in Development', async () => {
    const persistence = createPersistence();
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => ({ workflowRunId: 'workflow:validation:1' })),
    };
    const service = createService(persistence, provider, 'development');

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationClaim.work.kind === 'validation'
        ? validationClaim.work.validationRunId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: true });

    expect(provider.start).toHaveBeenCalledWith(validationClaim.work);
  });

  it.each(['preview', 'production'])(
    'starts and acknowledges publication Workflows in %s',
    async (environment) => {
      const persistence = createPersistence({
        claimPublication: async () => publicationClaim,
      });
      const provider: WorkshopWorkflowDispatchProvider = {
        start: vi.fn(async () => ({ workflowRunId: 'workflow:publication:1' })),
      };
      const service = createService(persistence, provider, environment);

      await expect(service.dispatch({
        kind: 'publication',
        releasePublicationId: publicationClaim.work.kind === 'publication'
          ? publicationClaim.work.releasePublicationId
          : '',
      })).resolves.toEqual({ claimed: true, acknowledged: true });

      expect(provider.start).toHaveBeenCalledWith(publicationClaim.work);
      expect(persistence.acknowledgePublication).toHaveBeenCalledWith(
        transaction,
        publicationClaim,
        'workflow:publication:1',
      );
      expect(persistence.failPublication).not.toHaveBeenCalled();
    },
  );

  it('starts and acknowledges a Script Review attempt only through its own persistence', async () => {
    const persistence = createPersistence({
      claimScriptReview: vi.fn(async () => scriptReviewClaim),
    });
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => ({ workflowRunId: 'workflow:script-review:1' })),
    };
    const service = createService(persistence, provider, 'development');

    await expect(service.dispatch({
      kind: 'script_review',
      attemptId: scriptReviewAttemptId,
    })).resolves.toEqual({ claimed: true, acknowledged: true });

    expect(persistence.claimScriptReview).toHaveBeenCalledWith(transaction, scriptReviewAttemptId);
    expect(provider.start).toHaveBeenCalledWith(scriptReviewClaim.work);
    expect(persistence.acknowledgeScriptReview).toHaveBeenCalledWith(
      transaction,
      scriptReviewClaim,
      'workflow:script-review:1',
    );
    expect(persistence.claimValidation).not.toHaveBeenCalled();
    expect(persistence.claimPublication).not.toHaveBeenCalled();
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
  });

  it('fails a Script Review attempt whose provider cannot start', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const cause = new Error('Script Review runtime is not configured');
    const persistence = createPersistence({
      claimScriptReview: async () => scriptReviewClaim,
    });
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => {
        throw cause;
      }),
    };
    const service = createService(persistence, provider, 'preview');

    await expect(service.dispatch({
      kind: 'script_review',
      attemptId: scriptReviewAttemptId,
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    expect(persistence.failScriptReview).toHaveBeenCalledWith(
      transaction,
      scriptReviewClaim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    );
    expect(persistence.failValidation).not.toHaveBeenCalled();
    expect(persistence.failPublication).not.toHaveBeenCalled();
    expect(persistence.acknowledgeScriptReview).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(cause, expect.objectContaining({
      subsystem: 'script_review',
      actionId: scriptReviewAttemptId,
      workItemId: scriptReviewClaim.work.kind === 'script_review'
        ? scriptReviewClaim.work.submissionId
        : '',
      outcome: 'unknown',
    }), undefined);
  });

  it('starts and acknowledges exactly the requested committed validation run', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const persistence = createPersistence();
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => ({ workflowRunId: 'workflow:validation:1' })),
    };
    const service = createService(persistence, provider);

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationClaim.work.kind === 'validation'
        ? validationClaim.work.validationRunId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: true });

    expect(provider.start).toHaveBeenCalledWith(validationClaim.work);
    expect(persistence.acknowledgeValidation).toHaveBeenCalledWith(
      transaction,
      validationClaim,
      'workflow:validation:1',
    );
    expect(report).not.toHaveBeenCalled();
  });

  it('persists a redacted failure and does not retry a provider start', async () => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const cause = new Error('secret provider response');
    const persistence = createPersistence();
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => {
        throw cause;
      }),
    };
    const service = createService(persistence, provider);

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationClaim.work.kind === 'validation'
        ? validationClaim.work.validationRunId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    expect(provider.start).toHaveBeenCalledOnce();
    expect(persistence.failValidation).toHaveBeenCalledWith(
      transaction,
      validationClaim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    );
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledWith(cause, expect.objectContaining({
      level: 'warning',
      subsystem: 'validation',
      actionId: validationClaim.work.kind === 'validation' ? validationClaim.work.dispatchId : '',
      workItemId: validationClaim.work.kind === 'validation' ? validationClaim.work.validationRunId : '',
      attempt: 2,
      retryable: true,
      outcome: 'unknown',
      errorProjection: expect.objectContaining({ phase: 'provider_start' }),
    }), undefined);
  });

  it('reports a provider timeout as an unknown start outcome', async () => {
    vi.useFakeTimers();
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const persistence = createPersistence();
    const service = createService(persistence, { start: () => new Promise(() => {}) });
    const pending = service.dispatch({
      kind: 'validation',
      validationRunId: validationClaim.work.kind === 'validation' ? validationClaim.work.validationRunId : '',
    });
    await vi.advanceTimersByTimeAsync(WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS * 1_000);
    await expect(pending).resolves.toEqual({ claimed: true, acknowledged: false });
    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith(
      expect.objectContaining({ timeoutMs: WORKSHOP_WORKFLOW_PROVIDER_TIMEOUT_SECONDS * 1_000 }),
      expect.objectContaining({
        // The timed-out create may still have started the instance.
        outcome: 'unknown',
        errorProjection: expect.objectContaining({ phase: 'provider_start' }),
      }),
      undefined,
    );
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
  });

  it('ends a publication attempt when its provider cannot start', async () => {
    const persistence = createPersistence({
      claimPublication: async () => publicationClaim,
    });
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => {
        throw new Error('secret provider response');
      }),
    };
    const service = createService(persistence, provider, 'preview');

    await expect(service.dispatch({
      kind: 'publication',
      releasePublicationId: publicationClaim.work.kind === 'publication'
        ? publicationClaim.work.releasePublicationId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    expect(persistence.failPublication).toHaveBeenCalledWith(
      transaction,
      publicationClaim,
      {
        code: 'provider_temporarily_unavailable',
        classification: 'transient_provider',
        retryable: true,
      },
    );
    expect(persistence.failValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
  });

  it.each([
    ['a null result', () => null],
    ['a missing identity', () => ({})],
    ['a non-canonical identity', () => ({ workflowRunId: 'e\u0301' })],
    ['an unreadable identity', () => Object.defineProperty({}, 'workflowRunId', {
      get() {
        throw new Error('private provider response');
      },
    })],
  ])('fails %s without acknowledging it', async (_name, result) => {
    const report = vi.fn();
    installWorkshopFailureReporter(report);
    const persistence = createPersistence();
    const provider = {
      start: async () => result(),
    } satisfies WorkshopWorkflowDispatchProvider;
    const service = createService(persistence, provider);

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: validationClaim.work.kind === 'validation'
        ? validationClaim.work.validationRunId
        : '',
    })).resolves.toEqual({ claimed: true, acknowledged: false });

    expect(persistence.failValidation).toHaveBeenCalledWith(
      transaction,
      validationClaim,
      {
        code: 'provider_contract_invalid',
        classification: 'terminal_contract',
        retryable: false,
      },
    );
    expect(persistence.acknowledgeValidation).not.toHaveBeenCalled();
    expect(persistence.acknowledgePublication).not.toHaveBeenCalled();
    expect(report).toHaveBeenCalledOnce();
    expect(report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
      level: 'error',
      attempt: 2,
      retryable: false,
      outcome: 'unknown',
      errorProjection: expect.objectContaining({
        code: 'provider_contract_invalid',
        phase: 'decode_provider_result',
      }),
    }), undefined);
  });

  it('does not call a provider when the explicit target lost the database claim', async () => {
    const persistence = createPersistence({
      claimValidation: async () => null,
    });
    const provider: WorkshopWorkflowDispatchProvider = {
      start: vi.fn(async () => ({ workflowRunId: 'workflow:validation:1' })),
    };
    const service = createService(persistence, provider);

    await expect(service.dispatch({
      kind: 'validation',
      validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37110',
    })).resolves.toEqual({ claimed: false, acknowledged: false });
    expect(provider.start).not.toHaveBeenCalled();
  });
});
