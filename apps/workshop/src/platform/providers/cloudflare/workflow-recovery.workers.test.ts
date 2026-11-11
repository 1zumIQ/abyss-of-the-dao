import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DrizzleQueryError } from 'drizzle-orm';
import {
  publicationAttemptLeaseExpiredFailureV1,
  type WorkshopRegistryPublicationRecoveryService,
} from '@daoyuan/publication/domain';

const mocks = vi.hoisted(() => ({
  publicationHead: vi.fn(),
  settlePreRegistry: vi.fn(),
  claimPublication: vi.fn(),
  settleRegistry: vi.fn<WorkshopRegistryPublicationRecoveryService['settleExhaustedReleaseExecution']>(),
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

vi.mock('@daoyuan/publication/server/expired-workflow-recovery', async (importOriginal) => {
  const { createWorkshopPublicationRecoveryService } = await importOriginal<
    typeof import('@daoyuan/publication/server/expired-workflow-recovery')
  >();
  return {
    createWorkshopPublicationRecoveryService: (...args: Parameters<typeof createWorkshopPublicationRecoveryService>) => ({
      ...createWorkshopPublicationRecoveryService(...args),
      settleExpiredPreRegistry: mocks.settlePreRegistry,
      readExpiredHead: mocks.publicationHead,
      claimExpired: mocks.claimPublication,
    }),
  };
});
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
const publicationCandidate = {
  kind: 'eligible' as const,
  requestId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
  releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37105',
  attemptId,
  workflowRunId: `publication-${attemptId}`,
  generation: 1,
  recoveryAttemptCount: 0,
  recoveryClaimedAt: null,
};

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

const registryRecovery = { settleExhaustedReleaseExecution: mocks.settleRegistry };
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
  mocks.settlePreRegistry.mockResolvedValue([]);
  mocks.validationRuns.mockResolvedValue([]);
  mocks.scriptReviewRuns.mockResolvedValue([]);
});

describe('Preview database activation', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  function connectionTimeout(query = 'begin') {
    return new DrizzleQueryError(query, [], Object.assign(
      new Error('Timed out while creating a new server connection.'),
      { code: '58000' },
    ));
  }

  it('retries initial BEGIN failures in all three families before recovering work once', async () => {
    mocks.settlePreRegistry.mockRejectedValueOnce(connectionTimeout())
      .mockRejectedValueOnce(new DrizzleQueryError('begin', [], new Error('Connection terminated unexpectedly')));
    mocks.validationRuns.mockRejectedValueOnce(connectionTimeout());
    mocks.scriptReviewRuns.mockRejectedValueOnce(connectionTimeout());
    mocks.publicationHead.mockResolvedValue(publicationCandidate);
    mocks.claimPublication.mockResolvedValue('claimed');
    const publication = workflowBinding('errored');

    const recovery = recoverWorkshopExpiredWorkflows(environment(
      publication.binding, workflowBinding('running').binding,
    ), dependencies);
    await vi.advanceTimersByTimeAsync(4_999);
    expect(publication.binding.get).not.toHaveBeenCalled();
    await vi.runAllTimersAsync();
    await recovery;

    expect(publication.restart).toHaveBeenCalledOnce();
    expect(mocks.validationRuns).toHaveBeenCalledTimes(2);
    expect(mocks.scriptReviewRuns).toHaveBeenCalledTimes(2);
    expect(mocks.report.mock.calls.map(([, context]) => context.operation))
      .toEqual(['recover_registry_head_restarted']);
  });

  it.each([
    ['exhausted activation', () => connectionTimeout(), 3],
    ['authentication failure', () => new DrizzleQueryError('begin', [], Object.assign(new Error('Authentication failed'), { code: '28P01' })), 1],
    ['statement failure', () => connectionTimeout('select * from workshop_release_publications'), 1],
    ['uncertain commit', () => new DrizzleQueryError('commit', [], new Error('Connection terminated unexpectedly')), 1],
  ] as const)('reports %s without replaying business work', async (_name, failure, attempts) => {
    const error = failure();
    mocks.settlePreRegistry.mockRejectedValue(error);
    const publication = workflowBinding('errored');

    const recovery = recoverWorkshopExpiredWorkflows(environment(
      publication.binding, workflowBinding('running').binding,
    ), dependencies);
    await vi.runAllTimersAsync();
    await recovery;

    expect(mocks.settlePreRegistry).toHaveBeenCalledTimes(attempts);
    expect(publication.binding.get).not.toHaveBeenCalled();
    expect(mocks.validationRuns).toHaveBeenCalledOnce();
    expect(mocks.scriptReviewRuns).toHaveBeenCalledOnce();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(error, expect.objectContaining({
      operation: 'recover_expired_workflow', subsystem: 'publication',
    }));
  });

  it('does not replay recovery when a later BEGIN fails', async () => {
    const error = connectionTimeout();
    mocks.publicationHead.mockRejectedValue(error);
    mocks.settlePreRegistry.mockResolvedValue([{
      releasePublicationId: publicationCandidate.releasePublicationId,
      attemptId,
      workflowRunId: publicationCandidate.workflowRunId,
    }]);

    const recovery = recoverWorkshopExpiredWorkflows(environment(
      workflowBinding('running').binding, workflowBinding('running').binding,
    ), dependencies);
    await vi.runAllTimersAsync();
    await recovery;

    expect(mocks.settlePreRegistry).toHaveBeenCalledOnce();
    expect(mocks.report.mock.calls.map(([, context]) => context.operation))
      .toEqual(['recover_pre_registry_settled', 'recover_expired_workflow']);
    expect(mocks.report).toHaveBeenLastCalledWith(error, expect.objectContaining({ subsystem: 'publication' }));
  });

  it('keeps Production recovery failures immediate', async () => {
    const error = connectionTimeout();
    mocks.settlePreRegistry.mockRejectedValue(error);

    const recovery = recoverWorkshopExpiredWorkflows({
      ...environment(workflowBinding('running').binding, workflowBinding('running').binding),
      DAOYUAN_ENVIRONMENT: 'production',
    }, dependencies);
    await vi.runAllTimersAsync();
    await recovery;

    expect(mocks.settlePreRegistry).toHaveBeenCalledOnce();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(error, expect.objectContaining({
      operation: 'recover_expired_workflow', subsystem: 'publication',
    }));
  });
});

it('reports durable pre-Registry settlement without restarting the failed build', async () => {
  const settled = {
    releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37105',
    attemptId,
    workflowRunId: `publication-${attemptId}`,
    generation: 1,
  };
  mocks.settlePreRegistry.mockResolvedValue([settled]);
  const publication = workflowBinding('errored');
  vi.mocked(publication.binding.get).mockRejectedValue(new Error('Provider unavailable'));

  await recoverWorkshopExpiredWorkflows(environment(
    publication.binding, workflowBinding('running').binding,
  ), dependencies);

  expect(publication.binding.get).not.toHaveBeenCalled();
  expect(publication.restart).not.toHaveBeenCalled();
  expect(mocks.settleRegistry).not.toHaveBeenCalled();
  expect(mocks.sendRegistryQueueMessage).not.toHaveBeenCalled();
  expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), expect.objectContaining({
    level: 'warning',
    operation: 'recover_pre_registry_settled',
    workItemId: settled.releasePublicationId,
    actionId: attemptId,
    executionId: settled.workflowRunId,
  }));
});

it('restarts the exact errored publication after its durable recovery claim', async () => {
  const candidate = publicationCandidate;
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
    ...publicationCandidate,
    recoveryAttemptCount: 3,
    recoveryClaimedAt: new Date('2026-10-31T00:00:00Z'),
  };
  const identity = {
    workItemId: candidate.requestId,
    executionId: candidate.workflowRunId,
  };
  const settlementRecord = {
    address: {
      releasePublicationId: candidate.releasePublicationId,
      attemptId,
      workflowRunId: candidate.workflowRunId,
      generation: candidate.generation,
    },
    phase: {
      owner: 'registry', phase: 'publish_registry_snapshot', registryRequestId: candidate.requestId,
    },
    failure: publicationAttemptLeaseExpiredFailureV1,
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

  it.each([
    ['errored', 'failed'],
    ['terminated', 'failed'],
    ['errored', 'published'],
  ] as const)(
    'settles a %s head as %s without restarting it',
    async (status, outcome) => {
      mocks.settleRegistry.mockResolvedValue(outcome);

      const publication = await recoverTerminal(status);

      expect(publication.restart).not.toHaveBeenCalled();
      expect(mocks.settleRegistry).toHaveBeenCalledExactlyOnceWith(settlementRecord);
      expect(mocks.sendRegistryQueueMessage).toHaveBeenCalledExactlyOnceWith({
        kind: 'request_committed', requestId: candidate.requestId,
      });
      expect(mocks.report).toHaveBeenCalledExactlyOnceWith(expect.any(Error), {
        level: 'warning',
        boundary: 'scheduled',
        subsystem: 'publication',
        operation: `recover_registry_head_settled_${outcome}`,
        retryable: outcome === 'failed',
        ...identity,
      });
    },
  );

  it.each(['claimed', 'settle_exhausted'] as const)(
    'continues Registry recovery after settling a separate pre-Registry execution: %s', async (claim) => {
      const preRegistry = {
        releasePublicationId: '019b1022-8a8e-7a86-96e8-3d458ac37106',
        attemptId: '019b1022-8a8e-7a86-96e8-3d458ac37107',
        workflowRunId: 'publication-019b1022-8a8e-7a86-96e8-3d458ac37107',
        generation: 1,
      };
      mocks.settlePreRegistry.mockResolvedValue([preRegistry]);
      const head = claim === 'claimed' ? publicationCandidate : candidate;
      mocks.publicationHead.mockResolvedValue(head);
      mocks.claimPublication.mockResolvedValue(claim);
      mocks.settleRegistry.mockResolvedValue('failed');
      const publication = workflowBinding('errored');

      await recoverWorkshopExpiredWorkflows(environment(
        publication.binding, workflowBinding('running').binding,
      ), dependencies);

      expect(publication.binding.get).toHaveBeenCalledExactlyOnceWith(head.workflowRunId);
      expect(mocks.report).toHaveBeenCalledTimes(2);
      expect(mocks.report).toHaveBeenCalledWith(expect.any(Error), expect.objectContaining({
        operation: 'recover_pre_registry_settled',
        workItemId: preRegistry.releasePublicationId,
        actionId: preRegistry.attemptId,
        executionId: preRegistry.workflowRunId,
      }));
      if (claim === 'claimed') {
        expect(publication.restart).toHaveBeenCalledOnce();
        expect(mocks.settleRegistry).not.toHaveBeenCalled();
        expect(mocks.sendRegistryQueueMessage).not.toHaveBeenCalled();
      } else {
        expect(publication.restart).not.toHaveBeenCalled();
        expect(mocks.settleRegistry).toHaveBeenCalledExactlyOnceWith(settlementRecord);
        expect(mocks.sendRegistryQueueMessage).toHaveBeenCalledExactlyOnceWith({
          kind: 'request_committed', requestId: head.requestId,
        });
      }
    },
  );

  it('reports an incomplete settlement with its identity and leaves the run stopped', async () => {
    const failure = new Error('Registry current pointer state requires reconciliation');
    mocks.settleRegistry.mockRejectedValue(failure);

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
    expect(mocks.settleRegistry).not.toHaveBeenCalled();
    expect(mocks.report).toHaveBeenCalledExactlyOnceWith(failure, {
      boundary: 'scheduled',
      subsystem: 'publication',
      operation: 'recover_registry_head_handoff',
      retryable: true,
      ...identity,
    });

    mocks.settleRegistry.mockResolvedValue('failed');
    await recoverTerminal();
    expect(mocks.settleRegistry).toHaveBeenCalledExactlyOnceWith(settlementRecord);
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
          startWikiPublication: async () => false,
        });
        return message;
      }
      let earlyDelivery: Awaited<ReturnType<typeof deliver>> | undefined;
      mocks.sendRegistryQueueMessage.mockImplementationOnce(async (data) => {
        messages.push(registryMetadataQueueMessageCodec.encode(data));
        earlyDelivery = await deliver(1);
      });
      mocks.settleRegistry.mockImplementationOnce(async () => {
        published = true;
        if (loseSettlementResponse) throw new Error('Response lost after commit');
        return 'published';
      });

      await recoverTerminal();
      // Assert outside the send callback: recovery catches its errors.
      expect(earlyDelivery?.ack).not.toHaveBeenCalled();
      expect(earlyDelivery?.retry).toHaveBeenCalledOnce();
      expect(refresh).not.toHaveBeenCalled();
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
      expect(mocks.settleRegistry).toHaveBeenCalledOnce();
    },
  );
});

it('leaves active work alone and settles an exhausted validation through its owner', async () => {
  mocks.publicationHead.mockResolvedValue(publicationCandidate);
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
