import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  publicationHead: vi.fn(),
  claimPublication: vi.fn(),
  settlePublication: vi.fn(),
  sendRegistryQueueMessage: vi.fn(),
  validationRuns: vi.fn(),
  claimValidation: vi.fn(),
  observeValidation: vi.fn(),
  settleValidation: vi.fn(),
  scriptReviewRuns: vi.fn(),
  settleScriptReview: vi.fn(),
  releaseReview: vi.fn(),
  report: vi.fn(),
}));

vi.mock('agents', () => ({
  getAgentByName: async () => ({ releaseReview: mocks.releaseReview }),
}));
vi.mock('@daoyuan/script-review/server/execution-recovery', () => ({
  createScriptReviewExecutionRecovery: () => ({
    listUnsettledRuns: mocks.scriptReviewRuns,
    settleAbandonedRun: mocks.settleScriptReview,
  }),
}));

vi.mock('@daoyuan/publication/server/expired-workflow-recovery', () => ({
  createWorkshopPublicationRecoveryService: () => ({
    readExpiredHead: mocks.publicationHead,
    claimExpired: mocks.claimPublication,
    settleExhausted: mocks.settlePublication,
  }),
}));
vi.mock('@daoyuan/validation/server/recovery', () => ({
  createWorkshopValidationRecoveryService: () => ({
    listExpiredValidationWorkflowRuns: mocks.validationRuns,
    claimExpiredValidationWorkflowRun: mocks.claimValidation,
    observeExpiredValidationWorkflowRun: mocks.observeValidation,
    settleExhaustedValidationWorkflowRun: mocks.settleValidation,
  }),
}));
vi.mock('@daoyuan/workshop-observability/server', () => ({
  reportWorkshopFailure: mocks.report,
}));
vi.mock('@daoyuan/workshop-observability/server/reporter', () => ({
  reportWorkshopFailure: mocks.report,
}));

import { registryMetadataQueueMessageCodec } from '@daoyuan/registry/domain/metadata-queue-message';
import type { RegistryMetadataQueueDrainResult } from '@daoyuan/registry/server/publication/metadata-queue';
import { routeWorkshopRegistryMetadataQueueBatch } from './registry-metadata-consumer';
import { recoverWorkshopExpiredWorkflows } from './workflow-recovery';

const attemptId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const validationRunId = '019b1022-8a8e-7a86-96e8-3d458ac37103';

function workflowBinding(status: string) {
  const restart = vi.fn(async () => undefined);
  return {
    binding: {
      get: vi.fn(async () => ({
        status: async () => ({ status }),
        restart,
      })),
    } as unknown as Workflow,
    restart,
  };
}

const registryRecovery = { settleExhaustedReleaseExecution: vi.fn() };
const dependencies = {
  getRegistryPublicationRecovery: () => registryRecovery,
  sendRegistryQueueMessage: mocks.sendRegistryQueueMessage,
};

function environment(publication: Workflow, validation: Workflow) {
  return {
    DAOYUAN_ENVIRONMENT: 'preview',
    WORKSHOP_PUBLICATION_WORKFLOW: publication,
    WORKSHOP_VALIDATION_WORKFLOW: validation,
  } as CloudflareEnv;
}

beforeEach(() => {
  for (const mock of Object.values(mocks)) mock.mockReset();
  mocks.publicationHead.mockResolvedValue(null);
  mocks.validationRuns.mockResolvedValue([]);
  mocks.scriptReviewRuns.mockResolvedValue([]);
});

it('restarts the exact errored publication after its durable recovery claim', async () => {
  const candidate = {
    kind: 'eligible',
    requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
  };
  mocks.publicationHead.mockResolvedValue(candidate);
  mocks.claimPublication.mockResolvedValue('claimed');
  const publication = workflowBinding('errored');
  const validation = workflowBinding('running');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ), dependencies);

  expect(mocks.claimPublication).toHaveBeenCalledWith(candidate);
  expect(publication.restart).toHaveBeenCalledOnce();
  expect(validation.restart).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
    level: 'warning',
    boundary: 'scheduled',
    subsystem: 'publication',
    operation: 'recover_registry_head_restarted',
    retryable: true,
    workItemId: candidate.requestId,
    executionId: candidate.workflowRunId,
  });
});

describe('exhausted publication recovery', () => {
  const candidate = {
    kind: 'eligible',
    requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
  };
  const identity = {
    workItemId: candidate.requestId,
    executionId: candidate.workflowRunId,
  };

  async function recoverTerminal(status: 'errored' | 'terminated' = 'errored') {
    mocks.publicationHead.mockResolvedValue(candidate);
    mocks.claimPublication.mockResolvedValue('settle_exhausted');
    const publication = workflowBinding(status);
    await recoverWorkshopExpiredWorkflows(environment(
      publication.binding,
      workflowBinding('running').binding,
    ), dependencies);
    return publication;
  }

  it.each(['errored', 'terminated'] as const)(
    'fails a %s head through the Registry owner instead of restarting it',
    async (status) => {
      mocks.settlePublication.mockResolvedValue({ status: 'failed' });

      const publication = await recoverTerminal(status);

      expect(publication.restart).not.toHaveBeenCalled();
      expect(mocks.settlePublication).toHaveBeenCalledExactlyOnceWith(
        candidate,
        registryRecovery,
      );
      expect(mocks.sendRegistryQueueMessage).toHaveBeenCalledExactlyOnceWith({
        kind: 'request_committed', requestId: candidate.requestId,
      });
      expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'publication',
        operation: 'recover_registry_head_settled_failed',
        retryable: true,
        ...identity,
      });
    },
  );

  it('hands consumer refresh to the Queue for the head a settlement committed', async () => {
    mocks.settlePublication.mockResolvedValue({
      status: 'published',
      value: { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37109', changed: true, recovery: 'committed' },
    });

    await recoverTerminal();

    expect(mocks.sendRegistryQueueMessage).toHaveBeenCalledExactlyOnceWith({
      kind: 'request_committed',
      requestId: candidate.requestId,
    });
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(
      expect.any(Error),
      expect.objectContaining({
        level: 'warning',
        operation: 'recover_registry_head_settled_published',
        retryable: false,
        ...identity,
      }),
    );
  });

  it('reports an incomplete settlement with its identity and leaves the run stopped', async () => {
    const failure = new Error('Registry current pointer state requires reconciliation');
    mocks.settlePublication.mockRejectedValue(failure);

    const publication = await recoverTerminal();

    expect(publication.restart).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'scheduled',
      subsystem: 'publication',
      operation: 'recover_registry_head_settlement',
      retryable: true,
      ...identity,
    });
  });

  it('leaves settlement for the next scan when the Queue handoff fails', async () => {
    const failure = new Error('Queue unavailable');
    mocks.sendRegistryQueueMessage.mockRejectedValueOnce(failure);

    const publication = await recoverTerminal();

    expect(publication.restart).not.toHaveBeenCalled();
    expect(mocks.settlePublication).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'scheduled',
      subsystem: 'publication',
      operation: 'recover_registry_head_handoff',
      retryable: true,
      ...identity,
    });

    mocks.settlePublication.mockResolvedValue({ status: 'failed' });
    await recoverTerminal();
    expect(mocks.settlePublication).toHaveBeenCalledExactlyOnceWith(candidate, registryRecovery);
  });

  it.each([false, true])(
    'retries cache refresh after settlement leaves the scan (lost response: %s)',
    async (loseSettlementResponse) => {
      let published = false;
      let cachedPage = 'Before publication';
      const messages: Array<ReturnType<typeof registryMetadataQueueMessageCodec.encode>> = [];
      const refresh = vi.fn(async () => { cachedPage = 'After publication'; })
        .mockRejectedValueOnce(new Error('Cache purge unavailable'));
      const drainer = {
        async drainNextMetadataRequest(): Promise<RegistryMetadataQueueDrainResult> {
          return published ? { status: 'empty' } : {
            status: 'blocked',
            reason: 'release_workflow',
            kind: 'release_published',
            requestId: candidate.requestId,
            leaseExpiresAt: new Date(0).toISOString(),
          };
        },
      };
      async function deliver(attempts: number) {
        const message = { body: messages[0], attempts, ack: vi.fn(), retry: vi.fn() };
        await routeWorkshopRegistryMetadataQueueBatch({
          queue: 'daoyuan-workshop-preview-registry-metadata',
          messages: [message],
        }, { DAOYUAN_ENVIRONMENT: 'preview' }, {
          getDrainer: () => drainer,
          getMaintenanceService: () => { throw new Error('Unexpected maintenance'); },
          refreshConsumerPages: refresh,
          sendQueueMessage: async () => { throw new Error('Unexpected continuation'); },
        });
        return message;
      }
      mocks.sendRegistryQueueMessage.mockImplementationOnce(async (data) => {
        messages.push(registryMetadataQueueMessageCodec.encode(data));
        // A fast consumer must wait for the release before it can acknowledge.
        const early = await deliver(1);
        expect(early.ack).not.toHaveBeenCalled();
        expect(early.retry).toHaveBeenCalledOnce();
        expect(refresh).not.toHaveBeenCalled();
        expect(published).toBe(false);
      });
      mocks.settlePublication.mockImplementationOnce(async () => {
        published = true;
        if (loseSettlementResponse) throw new Error('Response lost after commit');
        return {
          status: 'published',
          value: { releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37109', changed: true, recovery: 'committed' },
        };
      });

      await recoverTerminal();
      expect(published).toBe(true);
      expect(messages).toHaveLength(1);
      expect(cachedPage).toBe('Before publication');

      mocks.publicationHead.mockResolvedValue(null);
      await recoverWorkshopExpiredWorkflows(environment(
        workflowBinding('errored').binding,
        workflowBinding('running').binding,
      ), dependencies);
      expect(messages).toHaveLength(1);

      const failedRefresh = await deliver(2);
      expect(failedRefresh.ack).not.toHaveBeenCalled();
      expect(failedRefresh.retry).toHaveBeenCalledOnce();
      expect(cachedPage).toBe('Before publication');

      const retriedRefresh = await deliver(3);
      expect(retriedRefresh.ack).toHaveBeenCalledOnce();
      expect(retriedRefresh.retry).not.toHaveBeenCalled();
      expect(cachedPage).toBe('After publication');
      expect(mocks.settlePublication).toHaveBeenCalledOnce();
    },
  );
});

it('leaves active work alone and settles an exhausted validation through its owner', async () => {
  mocks.publicationHead.mockResolvedValue({
    kind: 'eligible',
    requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
  });
  const validationCandidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([validationCandidate]);
  mocks.claimValidation.mockResolvedValue({
    ...validationCandidate,
    kind: 'settle_exhausted',
  });
  mocks.settleValidation.mockResolvedValue({ kind: 'settled' });
  const publication = workflowBinding('running');
  const validation = workflowBinding('errored');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ), dependencies);

  expect(mocks.claimPublication).not.toHaveBeenCalled();
  expect(publication.restart).not.toHaveBeenCalled();
  expect(mocks.claimValidation).toHaveBeenCalledWith(validationCandidate);
  expect(mocks.settleValidation).toHaveBeenCalledOnce();
  expect(validation.restart).not.toHaveBeenCalled();
});

it('observes an active overdue validation so later runs can enter the bounded scan', async () => {
  const candidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([candidate]);
  mocks.observeValidation.mockResolvedValue('observed');
  const publication = workflowBinding('running');
  const validation = workflowBinding('waiting');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ), dependencies);

  expect(mocks.observeValidation).toHaveBeenCalledWith(candidate);
  expect(mocks.claimValidation).not.toHaveBeenCalled();
  expect(validation.restart).not.toHaveBeenCalled();
});

it('identifies the overdue validation when its Workflow state requires investigation', async () => {
  const candidate = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([candidate]);
  mocks.observeValidation.mockResolvedValue('observed');
  const publication = workflowBinding('running');
  const validation = workflowBinding('unknown');

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ), dependencies);

  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      operation: 'recover_validation_provider_mismatch',
      workItemId: validationRunId,
      executionId: candidate.workflowRunId,
    }),
  );
  expect(mocks.report.mock.calls[0]![1]).not.toHaveProperty('requestId');
});

it('continues to the next validation after a provider status failure', async () => {
  const nextRunId = '019b1022-8a8e-7a86-96e8-3d458ac37108';
  const first = {
    validationRunId,
    workflowRunId: `validation-${validationRunId}-${attemptId}`,
  };
  const second = {
    validationRunId: nextRunId,
    workflowRunId: `validation-${nextRunId}-${attemptId}`,
  };
  mocks.validationRuns.mockResolvedValue([first, second]);
  mocks.observeValidation.mockResolvedValue('observed');
  mocks.claimValidation.mockImplementation(async (candidate) => ({
    ...candidate,
    kind: 'restart',
  }));
  const publication = workflowBinding('running');
  const validation = workflowBinding('errored');
  vi.mocked(validation.binding.get).mockRejectedValueOnce(new Error('Provider unavailable'));

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding,
    validation.binding,
  ), dependencies);

  expect(mocks.observeValidation).toHaveBeenCalledWith(first);
  expect(mocks.claimValidation).toHaveBeenCalledWith(second);
  expect(validation.restart).toHaveBeenCalledOnce();
  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      operation: 'recover_validation_instance',
      workItemId: validationRunId,
      executionId: first.workflowRunId,
    }),
  );
  // The restart is a recovery outcome of the second run, not a new failure.
  expect(mocks.report).toHaveBeenCalledWith(
    expect.any(Error),
    expect.objectContaining({
      level: 'warning',
      operation: 'recover_validation_restarted',
      workItemId: nextRunId,
      executionId: second.workflowRunId,
    }),
  );
});

describe('Script Review recovery', () => {
  const run = { attemptId, workflowRunId: `script-review-${attemptId}`, status: 'pending' };

  function scriptReviewEnvironment(status: string | (() => Promise<never>)) {
    return {
      ...environment(workflowBinding('running').binding, workflowBinding('running').binding),
      WORKSHOP_SCRIPT_REVIEW_AGENT: {},
      WORKSHOP_SCRIPT_REVIEW_WORKFLOW: {
        get: vi.fn(typeof status === 'string' ? async () => ({ status: async () => ({ status }) }) : status),
      },
    } as unknown as CloudflareEnv;
  }

  it.each(['errored', 'terminated', 'complete'])('fails an attempt whose run is %s, then releases its Agent', async (status) => {
    mocks.scriptReviewRuns.mockResolvedValue([run]);
    mocks.settleScriptReview.mockResolvedValue(true);

    await recoverWorkshopExpiredWorkflows(scriptReviewEnvironment(status), dependencies);

    expect(mocks.settleScriptReview).toHaveBeenCalledExactlyOnceWith(run);
    expect(mocks.releaseReview).toHaveBeenCalledOnce();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
      level: 'warning',
      operation: 'recover_script_review_settled',
      actionId: attemptId,
      executionId: run.workflowRunId,
    }));
  });

  it.each(['queued', 'running', 'waiting', 'paused'])('leaves an attempt alone while its run is %s', async (status) => {
    mocks.scriptReviewRuns.mockResolvedValue([run]);

    await recoverWorkshopExpiredWorkflows(scriptReviewEnvironment(status), dependencies);

    expect(mocks.settleScriptReview).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('neither releases nor reports an attempt that settled first', async () => {
    mocks.scriptReviewRuns.mockResolvedValue([run]);
    mocks.settleScriptReview.mockResolvedValue(false);

    await recoverWorkshopExpiredWorkflows(scriptReviewEnvironment('errored'), dependencies);

    expect(mocks.releaseReview).not.toHaveBeenCalled();
    expect(mocks.report).not.toHaveBeenCalled();
  });

  it('reports a run ID that is not its attempt\'s, or a status it cannot read, without settling', async () => {
    mocks.scriptReviewRuns.mockResolvedValue([{ ...run, workflowRunId: 'script-review-other' }, run]);

    await recoverWorkshopExpiredWorkflows(scriptReviewEnvironment(() => Promise.reject(new Error('unavailable'))), dependencies);

    expect(mocks.settleScriptReview).not.toHaveBeenCalled();
    expect(mocks.report.mock.calls.map(([, context]) => context.operation)).toEqual([
      'recover_script_review_run_invalid',
      'recover_script_review_instance',
    ]);
  });
});
