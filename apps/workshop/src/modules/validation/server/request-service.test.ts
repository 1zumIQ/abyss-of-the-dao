import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import {
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';

import { createWorkshopValidationRequestService } from './request-service';
import type { WorkshopValidationService } from './service';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'transaction' });
const request = new Request('https://daoyuan.example/workshop/api/submissions');
const environment = Object.freeze({ VERCEL_ENV: 'preview' });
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
  overrides: Partial<WorkshopValidationService<typeof transaction>> = {},
): WorkshopValidationService<typeof transaction> {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop validation service operation');
  };
  return {
    prepareValidationRun: unused,
    executeValidationAttempt: unused,
    settleValidationRun: unused,
    settleExhaustedRecoveryClaim: unused,
    executeValidationRun: unused,
    promoteValidatedSubmission: unused,
    ...overrides,
  };
}

describe('Workshop validation request service submit outcomes', () => {
  it('returns committed queued work when the dispatch fast path is unavailable', async () => {
    const prepareValidationRun = vi.fn<
      WorkshopValidationService<typeof transaction>['prepareValidationRun']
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
      serviceWith({ prepareValidationRun }),
      { enqueueValidationRun },
    );

    await expect(service.validateDraft(request, command, environment))
      .resolves.toEqual(queuedRun);
    expect(prepareValidationRun).toHaveBeenCalledOnce();
    expect(enqueueValidationRun).toHaveBeenCalledWith(validationRunId);
  });

  it('explicitly dispatches an idempotent queued replay', async () => {
    const enqueueValidationRun = vi.fn(async () => ({
      workflowRunId: `validation:${validationRunId}`,
    }));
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
        WorkshopValidationService<typeof transaction>['prepareValidationRun']
      >(async () => ({ validationRunId, created: true, run }));
      const enqueueValidationRun = vi.fn(async () => ({
        workflowRunId: `validation:${validationRunId}`,
      }));
      const promoteValidatedSubmission = vi.fn<
        WorkshopValidationService<typeof transaction>['promoteValidatedSubmission']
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
      WorkshopValidationService<typeof transaction>['promoteValidatedSubmission']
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

  it('turns a reusable blocked-run signal into the complete persisted run fact', async () => {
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
    );

    await expect(service.submitDraft(request, command, environment)).resolves.toEqual({
      outcome: 'validation_blocked',
      report: blockedRun.report,
    });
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

    await expect(service.submitDraft(request, command, environment))
      .rejects.toMatchObject({ code: 'VALIDATION_RUN_STALE' });
  });
});
