import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';

const mocks = vi.hoisted(() => ({
  readPublicationStatus: vi.fn(),
  listPublicationOperations: vi.fn(),
}));

vi.mock('@/modules/publication/server/administration-runtime', () => ({
  getWorkshopPublicationAdministrationService: () => ({
    readPublicationStatus: mocks.readPublicationStatus,
    listPublicationOperations: mocks.listPublicationOperations,
  }),
}));

import {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} from './publication-read-operations';

const ids = {
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  profile: '01890d57-02d8-7cc1-98a1-123456789a03',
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
});

describe('Workshop publication review operations', () => {
  it('projects only reviewer-visible status', async () => {
    const reviewer = actor(['moderator']);
    const result = await readWorkshopPublicationStatus(reviewer, ids.publication);

    expect(result).toMatchObject({
      releasePublicationId: ids.publication,
      canRetry: true,
    });
    expect(result).not.toHaveProperty('activeAttemptId');
    expect(result.attempts[0]).not.toHaveProperty('workflowRunId');
  });

  it('rejects an ordinary publisher before reading reviewer-only state', async () => {
    await expect(readWorkshopPublicationStatus(actor([]), ids.publication))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(mocks.readPublicationStatus).not.toHaveBeenCalled();
  });
});

describe('Workshop publication request behavior', () => {
  it.each([
    { role: 'moderator', allowedPackageTypes: ['mod'] },
    { role: 'admin', allowedPackageTypes: ['dlc', 'mod'] },
  ] as const)('limits $role listings to permitted package types', async ({ role, allowedPackageTypes }) => {
    const query = { packageType: 'all', cursor: null, limit: 20 } as const;
    await listWorkshopPublicationOperations(actor([role]), query);

    expect(mocks.listPublicationOperations).toHaveBeenCalledWith({ allowedPackageTypes, query });
  });

  it('keeps DLC status admin-only', async () => {
    mocks.readPublicationStatus.mockResolvedValue(status('dlc:daoyuan.example'));

    await expect(readWorkshopPublicationStatus(
      actor(['moderator']),
      ids.publication,
    )).rejects.toMatchObject({ code: 'PUBLICATION_NOT_FOUND' });
    await expect(readWorkshopPublicationStatus(
      actor(['admin']),
      ids.publication,
    )).resolves.toMatchObject({ packageId: 'dlc:daoyuan.example' });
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
});
