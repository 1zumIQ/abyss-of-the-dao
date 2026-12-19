import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';

const mocks = vi.hoisted(() => ({
  readPublicationStatus: vi.fn(),
  listPublicationOperations: vi.fn(),
  readPublicationApprovals: vi.fn(),
}));

import { createWorkshopPublicationReviewReads } from './publication-read-operations';

const {
  listWorkshopPublicationOperations,
  readWorkshopPublicationStatus,
} = createWorkshopPublicationReviewReads(mocks);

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
    canRetry: false,
    activeAttemptId: null,
    releaseId: null,
    attemptCount: 1,
    attempts: [{
      attemptId: ids.attempt,
      releasePublicationId: ids.publication,
      reason: 'initial',
      initiatedByProfileId: ids.profile,
      status: 'pending',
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
  mocks.readPublicationApprovals.mockResolvedValue([]);
});

describe('Workshop publication review operations', () => {
  it('projects only reviewer-visible status', async () => {
    const reviewer = actor(['moderator']);
    const result = await readWorkshopPublicationStatus(reviewer, ids.publication);

    expect(result).toMatchObject({
      releasePublicationId: ids.publication,
      canRetry: false,
    });
    expect(result).not.toHaveProperty('activeAttemptId');
    expect(result.attempts[0]).not.toHaveProperty('initiatedByProfileId');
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
    { role: 'admin', allowedPackageTypes: ['mod', 'dlc'] },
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

  it('projects retry eligibility and failures', async () => {
    const pending = status();
    mocks.readPublicationStatus.mockResolvedValue({
      ...pending,
      status: 'running',
      activeAttemptId: ids.attempt,
      attempts: [{
        ...pending.attempts[0],
        status: 'running',
        startedAt: '2026-07-19T01:00:01.000Z',
      }],
    });
    await expect(readWorkshopPublicationStatus(
      actor(['moderator']),
      ids.publication,
    )).resolves.toMatchObject({
      status: 'running',
      canRetry: false,
    });

    const failure = {
      code: 'PUBLICATION_WORKFLOW_START_FAILED',
      classification: 'workflow_start' as const,
      retryable: false,
      safeMessage: 'Publication workflow could not start',
    };
    mocks.readPublicationStatus.mockResolvedValue({
      ...pending,
      status: 'failed',
      canRetry: false,
      activeAttemptId: null,
      attempts: [{
        ...pending.attempts[0],
        status: 'failed',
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
    expect(failed.attempts[0]).not.toHaveProperty('initiatedByProfileId');
    expect(failed.attempts[0]).not.toHaveProperty('releasePublicationId');
  });
});

describe('Workshop publication desk tasks', () => {
  const publisher = { publisherId: `pub_v1_${'a'.repeat(32)}`, displayName: 'Snow Studio', username: 'snowstudio' };
  const reviewer = { publisherId: `pub_v1_${'c'.repeat(32)}`, displayName: 'Moderator', username: 'moderator' };
  const otherPublication = '01890d57-02d8-7cc1-98a1-123456789a05';
  const submission = '01890d57-02d8-7cc1-98a1-123456789a06';

  function operation(releasePublicationId: string) {
    return {
      releasePublicationId,
      latestAttemptId: ids.attempt,
      packageId: `mod:${publisher.publisherId}.example`,
      packageType: 'mod',
      version: '1.0.0',
      status: 'pending',
      canRetry: false,
      failure: null,
      createdAt: '2026-07-19T01:00:00.000Z',
      updatedAt: '2026-07-19T01:00:00.000Z',
    } as const;
  }

  it('names each task by its work and the approval that started it', async () => {
    mocks.listPublicationOperations.mockResolvedValue({
      items: [operation(ids.publication), operation(otherPublication)],
      nextCursor: null,
    });
    mocks.readPublicationApprovals.mockResolvedValue([{
      releasePublicationId: ids.publication,
      submissionId: submission,
      displayName: 'Snow',
      publisher,
      decidedAt: '2026-07-19T00:59:00.000Z',
      reviewer,
    }]);

    const tasks = await listWorkshopPublicationOperations(actor(['moderator']), {
      packageType: 'all', cursor: null, limit: 20,
    });

    expect(mocks.readPublicationApprovals).toHaveBeenCalledWith([ids.publication, otherPublication]);
    // The second publication's package was deleted between the reads, so it leaves the page.
    expect(tasks.items).toEqual([{
      operation: operation(ids.publication),
      approval: {
        submissionId: submission,
        displayName: 'Snow',
        publisher,
        decidedAt: '2026-07-19T00:59:00.000Z',
        reviewer,
      },
    }]);
  });

  it('fails closed when an approval names a publisher for official DLC', async () => {
    mocks.listPublicationOperations.mockResolvedValue({
      items: [{ ...operation(ids.publication), packageId: 'dlc:daoyuan.example', packageType: 'dlc' }],
      nextCursor: null,
    });
    mocks.readPublicationApprovals.mockResolvedValue([{
      releasePublicationId: ids.publication,
      submissionId: submission,
      displayName: 'Snow',
      publisher,
      decidedAt: '2026-07-19T00:59:00.000Z',
      reviewer,
    }]);

    await expect(listWorkshopPublicationOperations(actor(['admin']), {
      packageType: 'all', cursor: null, limit: 20,
    })).rejects.toMatchObject({ code: 'PUBLICATION_INPUT_INVALID' });
  });
});
