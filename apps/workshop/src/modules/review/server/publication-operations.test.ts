import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import { WorkshopMutationOutcomeUnknownError } from '@/platform/mutation-outcome';

const mocks = vi.hoisted(() => ({
  readPublicationStatus: vi.fn(),
  listPublicationOperations: vi.fn(),
  registerManualRetry: vi.fn(),
  dispatch: vi.fn(),
}));

vi.mock('@/modules/publication/server/administration-runtime', () => ({
  getWorkshopPublicationAdministrationService: () => ({
    readPublicationStatus: mocks.readPublicationStatus,
    listPublicationOperations: mocks.listPublicationOperations,
  }),
}));
vi.mock('@/modules/publication/server/request-orchestration-runtime', () => ({
  getWorkshopPublicationAdministrationMutationService: () => ({
    registerManualRetry: mocks.registerManualRetry,
  }),
}));
vi.mock('@/platform/providers/workflow-dispatch-runtime', () => ({
  getWorkshopWorkflowDispatchService: () => ({ dispatch: mocks.dispatch }),
}));

import {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} from './publication-read-operations';
import { retryWorkshopPublication } from './publication-retry-operation';

const ids = {
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  profile: '01890d57-02d8-7cc1-98a1-123456789a03',
  clientRequest: '01890d57-02d8-7cc1-98a1-123456789a04',
} as const;

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return {
    profileId: ids.profile,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles,
  };
}

function status(
  packageId = `mod:pub_v1_${'a'.repeat(32)}.example`,
) {
  return {
    releasePublicationId: ids.publication,
    packageId,
    version: '1.0.0',
    status: 'pending',
    executable: true,
    retryAvailableAt: null,
    activeAttemptId: ids.attempt,
    releaseId: null,
    attemptCount: 1,
    attempts: [{
      attemptId: ids.attempt,
      releasePublicationId: ids.publication,
      reason: 'initial',
      initiatedByProfileId: ids.profile,
      status: 'pending',
      generation: null,
      workflowRunId: 'private-workflow-run-id',
      lease: null,
      createdAt: '2026-07-19T01:00:00.000Z',
      startedAt: null,
      finishedAt: null,
      failure: null,
    }],
    objects: { planned: 1, written: 0, verified: 0 },
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
  } as const;
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.readPublicationStatus.mockResolvedValue(status());
  mocks.listPublicationOperations.mockResolvedValue({ items: [], nextCursor: null });
  mocks.registerManualRetry.mockResolvedValue({
    changed: true,
    preparation: { status: 'ready' },
  });
  mocks.dispatch.mockResolvedValue({ claimed: true, acknowledged: true });
});

describe('Workshop publication review operations', () => {
  it('projects only reviewer-visible status and limits operation package types', async () => {
    const reviewer = actor(['moderator']);
    const result = await readWorkshopPublicationStatus(reviewer, ids.publication);
    await listWorkshopPublicationOperations(reviewer, {
      packageType: 'all',
      cursor: null,
      limit: 20,
    });

    expect(result).toMatchObject({
      releasePublicationId: ids.publication,
      canRetry: true,
    });
    expect(result).not.toHaveProperty('activeAttemptId');
    expect(result.attempts[0]).not.toHaveProperty('workflowRunId');
    expect(mocks.listPublicationOperations).toHaveBeenCalledWith({
      allowedPackageTypes: ['mod'],
      query: { packageType: 'all', cursor: null, limit: 20 },
    });
  });

  it('rejects an ordinary publisher before reading reviewer-only state', async () => {
    await expect(readWorkshopPublicationStatus(actor([]), ids.publication))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.readPublicationStatus).not.toHaveBeenCalled();
  });

  it('commits retry registration before Workflow dispatch and returns its durable receipt', async () => {
    const reviewer = actor(['moderator']);
    const transaction = {} as WorkshopDatabaseTransaction;
    let transactionOpen = false;
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      readActor: async () => reviewer,
      withExistingActor: async () => {
        throw new Error('Unexpected read identity path');
      },
      async withMutationActor(_request, mutation) {
        transactionOpen = true;
        const decision = await mutation(reviewer, transaction);
        transactionOpen = false;
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor: reviewer,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      },
    };
    mocks.dispatch.mockImplementation(async () => {
      expect(transactionOpen).toBe(false);
      return { claimed: true, acknowledged: true };
    });

    await expect(retryWorkshopPublication(
      identity,
      new Request('https://daoyuan.example/workshop/api/review/publications'),
      {
        releasePublicationId: ids.publication,
        clientRequestId: ids.clientRequest,
      },
      {},
    )).resolves.toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.clientRequest,
      changed: true,
    });
    expect(mocks.registerManualRetry).toHaveBeenCalledWith(expect.objectContaining({
      actor: reviewer,
      transaction,
      releasePublicationId: ids.publication,
    }));
    expect(mocks.dispatch).toHaveBeenCalledOnce();
    expect(mocks.readPublicationStatus).not.toHaveBeenCalled();
  });
});

describe('Workshop publication request behavior', () => {
  it('limits operation listings to each reviewer package capability', async () => {
    await listWorkshopPublicationOperations(actor(['moderator']), {
      packageType: 'all',
      cursor: null,
      limit: 20,
    });
    await listWorkshopPublicationOperations(actor(['admin']), {
      packageType: 'all',
      cursor: null,
      limit: 20,
    });

    expect(mocks.listPublicationOperations).toHaveBeenNthCalledWith(1, {
      allowedPackageTypes: ['mod'],
      query: { packageType: 'all', cursor: null, limit: 20 },
    });
    expect(mocks.listPublicationOperations).toHaveBeenNthCalledWith(2, {
      allowedPackageTypes: ['dlc', 'mod'],
      query: { packageType: 'all', cursor: null, limit: 20 },
    });
  });

  it('keeps DLC status admin-only and rejects ordinary publishers before mutation', async () => {
    mocks.readPublicationStatus.mockResolvedValue(status('dlc:daoyuan.example'));

    await expect(readWorkshopPublicationStatus(
      actor(['moderator']),
      ids.publication,
    )).rejects.toMatchObject({ code: 'PUBLICATION_NOT_FOUND' });
    await expect(readWorkshopPublicationStatus(
      actor(['admin']),
      ids.publication,
    )).resolves.toMatchObject({ packageId: 'dlc:daoyuan.example' });

    const publisher = actor([]);
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      readActor: async () => publisher,
      withExistingActor: async () => {
        throw new Error('Unexpected read identity path');
      },
      async withMutationActor(_request, mutation) {
        const decision = await mutation(
          publisher,
          {} as WorkshopDatabaseTransaction,
        );
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor: publisher,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      },
    };
    await expect(retryWorkshopPublication(
      identity,
      new Request('https://daoyuan.example/workshop/api/review/publications'),
      {
        releasePublicationId: ids.publication,
        clientRequestId: ids.clientRequest,
      },
      {},
    )).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.registerManualRetry).not.toHaveBeenCalled();
  });

  it('projects retry horizons and failures without execution internals', async () => {
    const retryAvailableAt = '2026-07-19T01:10:00.000Z';
    mocks.readPublicationStatus.mockResolvedValue({
      ...status(),
      status: 'running',
      executable: false,
      retryAvailableAt,
    });
    await expect(readWorkshopPublicationStatus(
      actor(['moderator']),
      ids.publication,
    )).resolves.toMatchObject({
      status: 'running',
      canRetry: false,
      retryAvailableAt,
    });

    const failure = {
      code: 'PUBLICATION_WORKFLOW_START_FAILED',
      classification: 'workflow_start' as const,
      retryable: false,
      safeMessage: 'Publication workflow could not start',
    };
    const pending = status();
    mocks.readPublicationStatus.mockResolvedValue({
      ...pending,
      status: 'failed',
      executable: false,
      activeAttemptId: null,
      attempts: [{
        ...pending.attempts[0],
        status: 'failed',
        workflowRunId: null,
        finishedAt: '2026-07-19T01:00:01.000Z',
        failure: { schemaVersion: 1, data: failure },
      }],
    });
    const failed = await readWorkshopPublicationStatus(
      actor(['moderator']),
      ids.publication,
    );
    expect(failed).toMatchObject({
      status: 'failed',
      canRetry: false,
      attempts: [{ failure }],
    });
    expect(failed.attempts[0]).not.toHaveProperty('workflowRunId');
  });

  it('redrives a replayed ready attempt and marks post-commit failure as unknown', async () => {
    const reviewer = actor(['moderator']);
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      readActor: async () => reviewer,
      withExistingActor: async () => {
        throw new Error('Unexpected read identity path');
      },
      async withMutationActor(_request, mutation) {
        const decision = await mutation(
          reviewer,
          {} as WorkshopDatabaseTransaction,
        );
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor: reviewer,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      },
    };
    mocks.registerManualRetry.mockResolvedValue({
      changed: false,
      preparation: { status: 'ready' },
    });
    await expect(retryWorkshopPublication(
      identity,
      new Request('https://daoyuan.example/workshop/api/review/publications'),
      { releasePublicationId: ids.publication, clientRequestId: ids.clientRequest },
      {},
    )).resolves.toEqual({
      releasePublicationId: ids.publication,
      attemptId: ids.clientRequest,
      changed: false,
    });
    expect(mocks.dispatch).toHaveBeenCalledOnce();

    mocks.dispatch.mockClear();
    mocks.registerManualRetry.mockResolvedValue({
      changed: true,
      preparation: { status: 'ready' },
    });
    mocks.dispatch.mockRejectedValue(new Error('dispatch persistence unavailable'));
    mocks.readPublicationStatus.mockClear();
    await expect(retryWorkshopPublication(
      identity,
      new Request('https://daoyuan.example/workshop/api/review/publications'),
      { releasePublicationId: ids.publication, clientRequestId: ids.clientRequest },
      {},
    )).rejects.toBeInstanceOf(WorkshopMutationOutcomeUnknownError);
    expect(mocks.readPublicationStatus).not.toHaveBeenCalled();
  });
});
