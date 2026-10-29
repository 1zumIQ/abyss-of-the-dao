import { afterEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server';
import {
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type ValidationRunReadModelV1,
} from '@daoyuan/validation/domain';
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { readWorkshopFailurePhase } from '@daoyuan/workshop-observability/server/failure-phase';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

import { createWorkshopValidationRequestService as createRequestService } from './request-service';

/** Request services under test hand off committed work only where a case observes it. */
function createWorkshopValidationRequestService<Transaction>(
  identity: Parameters<typeof createRequestService<Transaction>>[0],
  operations: Parameters<typeof createRequestService<Transaction>>[1],
  dispatcher: Parameters<typeof createRequestService<Transaction>>[2],
  deferCleanupOutbox: Parameters<typeof createRequestService<Transaction>>[3] = () => undefined,
  afterSubmitted: Parameters<typeof createRequestService<Transaction>>[4] = () => undefined,
) {
  return createRequestService(identity, operations, dispatcher, deferCleanupOutbox, afterSubmitted);
}
import type { WorkshopValidationRequestOperations } from './service';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'transaction' });
const request = new Request('https://daoyuan.example/workshop/api/submissions');
const environment = Object.freeze({ DAOYUAN_ENVIRONMENT: 'preview' });
const draftId = '01890d57-02d8-7cc1-98a1-123456789abd';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789abf';
const command = {
  schemaVersion: 1 as const,
  data: { draftId, expectedRevision: 3 },
};

const queuedRun: ValidationRunReadModelV1 = {
  validationRunId,
  snapshotId,
  draftId,
  revision: 3,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: 'v1',
  staleReasons: [],
  isStale: false,
  status: 'queued',
  queuedAt: '2026-07-18T00:00:00.000Z',
  canSubmit: false,
};

const reportIdentity = {
  validationRunId,
  snapshotId,
  draftId,
  revision: 3,
  sourceDraftHash: 'd'.repeat(64),
  snapshotHash: queuedRun.snapshotHash,
  catalogHash: queuedRun.catalogHash,
  rulesetVersion: queuedRun.rulesetVersion,
};

const blockedRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'completed',
  startedAt: '2026-07-18T00:00:01.000Z',
  completedAt: '2026-07-18T00:00:02.000Z',
  report: {
    ...reportIdentity,
    status: 'completed',
    findings: [{
      source: 'validation',
      ruleId: 'test.rule',
      ruleVersion: '1',
      code: 'invalid',
      severity: 'error',
      message: 'Invalid content',
      locator: { area: 'package', target: { kind: 'package' } },
      relatedLocators: [],
    }],
    summary: {
      errorCount: 1,
      warningCount: 0,
      infoCount: 0,
      gate: 'blocked',
    },
  },
  canSubmit: false,
};

const failedRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'failed',
  startedAt: '2026-07-18T00:00:01.000Z',
  failedAt: '2026-07-18T00:00:02.000Z',
  report: {
    ...reportIdentity,
    status: 'failed',
    failure: {
      code: 'rule_execution_timed_out',
      message: 'Rule timed out',
      retryable: true,
    },
  },
  canSubmit: false,
};

const passingRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'completed',
  startedAt: '2026-07-18T00:00:01.000Z',
  completedAt: '2026-07-18T00:00:02.000Z',
  report: {
    ...reportIdentity,
    status: 'completed',
    findings: [],
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    },
  },
  canSubmit: true,
};

const submittedOutcome: SubmitDraftOutcomeV1 = {
  outcome: 'submitted',
  submission: {
    submissionId: '01890d57-02d8-7cc1-98a1-123456789ac0',
    packageRecordId: '01890d57-02d8-7cc1-98a1-123456789ac1',
    packageId: `mod:${actor.publisherId}.snow`,
    workItemId: '01890d57-02d8-7cc1-98a1-123456789ac2',
    draftId,
    revision: 3,
    validationRunId,
    snapshotHash: queuedRun.snapshotHash,
    catalogHash: queuedRun.catalogHash,
    rulesetVersion: queuedRun.rulesetVersion,
    reportHash: 'e'.repeat(64),
    contentHash: 'f'.repeat(64),
    version: '1.0.0',
    workItemStatus: 'awaiting_review',
    submittedAt: '2026-07-18T00:00:03.000Z',
    changed: true,
  },
  report: passingRun.report,
};
const submittedMutation = Object.freeze({
  outcome: submittedOutcome,
  cleanupOutboxIds: Object.freeze(['01890d57-02d8-7cc1-98a1-123456789ade']),
});

function requestIdentity(): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: async () => actor,
    async withExistingActor(_request, callback) {
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(actor, transaction),
      };
    },
    async withMutationActor(_request, mutation) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
}

function serviceWith(
  overrides: Partial<WorkshopValidationRequestOperations<typeof transaction>> = {},
): WorkshopValidationRequestOperations<typeof transaction> {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop validation service operation');
  };
  return {
    prepareValidationRun: unused,
    promoteValidatedSubmission: unused,
    ...overrides,
  };
}

function captureFailures(): SanitizedWorkshopFailure[] {
  const failures: SanitizedWorkshopFailure[] = [];
  installWorkshopFailureReporter((error, context) => {
    const failure = reportWorkshopServerFailure(
      error,
      'cloudflare-worker',
      context,
      'test',
    );
    if (failure !== null) failures.push(failure);
    return failure;
  });
  return failures;
}

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
});

describe('Workshop validation request service submit outcomes', () => {
  it.each([
    ['validateDraft', 'validate_draft'],
    ['submitDraft', 'submit_draft'],
  ] as const)('returns committed queued work and a safe %s warning when dispatch is unavailable', async (method, operation) => {
    const failures = captureFailures();
    const prepareValidationRun = vi.fn<
      WorkshopValidationRequestOperations<typeof transaction>['prepareValidationRun']
    >(async () => ({
      validationRunId,
      created: true,
      run: queuedRun,
    }));
    const enqueueValidationRun = vi.fn(async () => {
      throw new Error('Workflow dispatcher unavailable');
    });
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        prepareValidationRun,
        promoteValidatedSubmission: async () => {
          throw new WorkshopValidationError(
            'VALIDATION_RUN_STALE',
            'No reusable validation run',
          );
        },
      }),
      { enqueueValidationRun },
    );

    await expect(service[method](request, command, environment))
      .resolves.toEqual(method === 'validateDraft'
        ? queuedRun
        : { outcome: 'validation_pending', run: queuedRun });
    expect(prepareValidationRun).toHaveBeenCalledOnce();
    expect(enqueueValidationRun).toHaveBeenCalledWith(validationRunId);
    expect(failures).toEqual([expect.objectContaining({
      level: 'warning',
      boundary: 'http',
      subsystem: 'validation',
      operation,
      error: {
        kind: 'UnknownFailure',
        phase: 'workflow_dispatch',
        classification: 'unknown',
        durationMs: expect.any(Number),
      },
    })]);
    expect(JSON.stringify(failures)).not.toContain('Workflow dispatcher unavailable');
  });

  it('preserves the original validation error and phase after a submit fallback', async () => {
    const snapshotError = new Error('Snapshot preparation failed');
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        promoteValidatedSubmission: async () => {
          throw new WorkshopValidationError('VALIDATION_RUN_STALE', 'No reusable validation run');
        },
        prepareValidationRun: () => runFailurePhase('validation_snapshot', () => {
          throw snapshotError;
        }),
      }),
      { enqueueValidationRun: vi.fn() },
    );

    await expect(service.submitDraft(request, command, environment)).rejects.toBe(snapshotError);
    expect(readWorkshopFailurePhase(snapshotError)).toMatchObject({ phase: 'validation_snapshot' });
  });

  it('explicitly dispatches an idempotent queued replay', async () => {
    const enqueueValidationRun = vi.fn(async () => undefined);
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        prepareValidationRun: async () => ({
          validationRunId,
          created: false,
          run: queuedRun,
        }),
      }),
      { enqueueValidationRun },
    );

    await expect(service.validateDraft(request, command, environment))
      .resolves.toEqual(queuedRun);
    expect(enqueueValidationRun).toHaveBeenCalledOnce();
    expect(enqueueValidationRun).toHaveBeenCalledWith(validationRunId);
  });

  it.each([
    ['blocked', blockedRun, 'validation_blocked'],
    ['failed', failedRun, 'validation_failed'],
    ['queued', queuedRun, 'validation_pending'],
  ] as const)(
    'validates when no reusable run exists and returns the complete %s fact',
    async (_name, run, expectedOutcome) => {
      const prepareValidationRun = vi.fn<
        WorkshopValidationRequestOperations<typeof transaction>['prepareValidationRun']
      >(async () => ({ validationRunId, created: true, run }));
      const enqueueValidationRun = vi.fn(async () => undefined);
      const promoteValidatedSubmission = vi.fn<
        WorkshopValidationRequestOperations<typeof transaction>['promoteValidatedSubmission']
      >(async () => {
        throw new WorkshopValidationError(
          'VALIDATION_RUN_STALE',
          'No reusable validation run',
        );
      });
      const service = createWorkshopValidationRequestService(
        requestIdentity(),
        serviceWith({
          prepareValidationRun,
          promoteValidatedSubmission,
        }),
        { enqueueValidationRun },
      );

      const outcome = await service.submitDraft(request, command, environment);

      expect(outcome.outcome).toBe(expectedOutcome);
      if (outcome.outcome === 'validation_pending') {
        expect(outcome.run).toEqual(run);
      } else if (
        outcome.outcome === 'validation_blocked'
        || outcome.outcome === 'validation_failed'
      ) {
        expect(outcome.report).toEqual(
          run.status === 'completed' || run.status === 'failed'
            ? run.report
            : undefined,
        );
      }
      expect(prepareValidationRun).toHaveBeenCalledWith(actor, transaction, command);
      expect(enqueueValidationRun).toHaveBeenCalledTimes(
        run.status === 'queued' ? 1 : 0,
      );
      expect(promoteValidatedSubmission).toHaveBeenCalledTimes(1);
    },
  );

  it('retries promotion after a newly completed passing validation run', async () => {
    const promoteValidatedSubmission = vi.fn<
      WorkshopValidationRequestOperations<typeof transaction>['promoteValidatedSubmission']
    >()
      .mockRejectedValueOnce(new WorkshopValidationError(
        'VALIDATION_RUN_STALE',
        'No reusable validation run',
      ))
      .mockResolvedValueOnce(submittedMutation);
    const deferCleanupOutbox = vi.fn();
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        prepareValidationRun: async () => ({
          validationRunId,
          created: true,
          run: passingRun,
        }),
        promoteValidatedSubmission,
      }),
      { enqueueValidationRun: vi.fn() },
      deferCleanupOutbox,
    );

    await expect(service.submitDraft(request, command, environment))
      .resolves.toEqual(submittedOutcome);
    expect(promoteValidatedSubmission).toHaveBeenCalledTimes(2);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(
      submittedMutation.cleanupOutboxIds[0],
      environment,
    );
  });

  it('hands fresh and replayed committed submissions to after-submit work', async () => {
    const { submission } = submittedOutcome as Extract<SubmitDraftOutcomeV1, { outcome: 'submitted' }>;
    const replayed = { ...submission, changed: false };
    const afterSubmitted = vi.fn();
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        promoteValidatedSubmission: vi.fn<
          WorkshopValidationRequestOperations<typeof transaction>['promoteValidatedSubmission']
        >()
          .mockResolvedValueOnce(submittedMutation)
          .mockResolvedValueOnce({
            outcome: { ...submittedOutcome, submission: replayed },
            cleanupOutboxIds: [],
          }),
      }),
      { enqueueValidationRun: vi.fn() },
      undefined,
      afterSubmitted,
    );

    await service.submitDraft(request, command, environment);
    await service.submitDraft(request, command, environment);
    expect(afterSubmitted.mock.calls).toEqual([
      [submission, environment],
      [replayed, environment],
    ]);
  });

  it('turns a reusable blocked-run signal into the complete persisted run fact', async () => {
    const afterSubmitted = vi.fn();
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        promoteValidatedSubmission: async () => {
          throw new WorkshopValidationError('VALIDATION_BLOCKED', 'Blocked');
        },
        prepareValidationRun: async () => ({
          validationRunId,
          created: false,
          run: blockedRun,
        }),
      }),
      { enqueueValidationRun: vi.fn() },
      undefined,
      afterSubmitted,
    );

    await expect(service.submitDraft(request, command, environment)).resolves.toEqual({
      outcome: 'validation_blocked',
      report: blockedRun.report,
    });
    expect(afterSubmitted).not.toHaveBeenCalled();
  });

  it.each([
    ['blocked', blockedRun],
    ['failed', failedRun],
    ['pending', queuedRun],
  ] as const)('never returns a stale %s run as the current submit outcome', async (_name, run) => {
    const staleRun = {
      ...run,
      staleReasons: ['revision_changed' as const],
      isStale: true,
      ...(run.status === 'completed' && run.report.summary.gate === 'passed'
        ? { canSubmit: false as const }
        : {}),
    } as ValidationRunReadModelV1;
    const service = createWorkshopValidationRequestService(
      requestIdentity(),
      serviceWith({
        promoteValidatedSubmission: async () => {
          throw new WorkshopValidationError('VALIDATION_RUN_STALE', 'Stale');
        },
        prepareValidationRun: async () => ({
          validationRunId,
          created: false,
          run: staleRun,
        }),
      }),
      { enqueueValidationRun: vi.fn() },
    );

    const result = service.submitDraft(request, command, environment);
    await expect(result).rejects.toMatchObject({ code: 'VALIDATION_RUN_STALE' });
    const error: unknown = await result.catch((failure: unknown) => failure);
    expect(readWorkshopFailurePhase(error).phase).not.toBe('response_projection');
  });
});
