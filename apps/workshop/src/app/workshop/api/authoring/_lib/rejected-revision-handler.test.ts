import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import { WorkshopReviewError } from '@daoyuan/review/domain';

const mocks = vi.hoisted(() => ({
  withMutationActor: vi.fn(),
  createAuthorRejectedRevision: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({
    withMutationActor: mocks.withMutationActor,
  }),
}));

vi.mock('@daoyuan/editor/authoring/server/rejected-revision', () => ({
  createAuthorRejectedRevision: mocks.createAuthorRejectedRevision,
}));

import {
  enabledWorkshopEnvironment,
  expectRefusedBeforeInput,
  jsonMutationRequest,
  unobservedParams,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createAuthorRejectedRevisionHttpHandler } from './rejected-revision-handler';

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const draftId = '01890d57-02d8-7cc1-98a1-123456789a02';
const revisionCasToken = `rejection_cas_v1_${'a'.repeat(43)}`;
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789a03',
  publisherId: `pub_v1_${'b'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = { active: false };

function request(): Request {
  return jsonMutationRequest(
    `/workshop/api/authoring/submissions/${submissionId}/revision`,
    { schemaVersion: 1, data: { revisionCasToken } },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries(enabledWorkshopEnvironment)) vi.stubEnv(key, value);
  mocks.withMutationActor.mockImplementation(async (
    _request: Request,
    operation: (viewer: WorkshopActor, value: typeof transaction) => Promise<{
      status: 'commit';
      value: unknown;
    }>,
  ) => {
    transaction.active = true;
    try {
      const outcome = await operation(actor, transaction);
      return { actor, result: outcome.value };
    } finally {
      transaction.active = false;
    }
  });
  mocks.createAuthorRejectedRevision.mockImplementation(async () => {
    expect(transaction.active).toBe(true);
    return { value: { draftId }, changed: true };
  });
});

afterEach(() => {
  transaction.active = false;
  vi.unstubAllEnvs();
});

describe('rejected revision authoring request behavior', () => {
  it('fails closed before params, auth, or body parsing', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    const params = unobservedParams();
    const bodyRequest = request();

    const response = await createAuthorRejectedRevisionHttpHandler(bodyRequest, params);

    await expectRefusedBeforeInput(response, { request: bodyRequest, params }, 404, 'NOT_FOUND', {
      outcomeUnknown: false,
    });
    expect(mocks.withMutationActor).not.toHaveBeenCalled();
  });

  it('commits the opaque CAS command through the Authoring owner', async () => {
    const response = await createAuthorRejectedRevisionHttpHandler(
      request(),
      Promise.resolve({ submissionId }),
    );

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      data: { draftId },
    });
    expect(mocks.createAuthorRejectedRevision).toHaveBeenCalledWith(
      actor,
      transaction,
      { submissionId, revisionCasToken },
    );

    mocks.createAuthorRejectedRevision.mockResolvedValue({
      value: { draftId },
      changed: false,
    });
    const replay = await createAuthorRejectedRevisionHttpHandler(
      request(),
      Promise.resolve({ submissionId }),
    );
    expect(replay.status).toBe(200);
  });

  it('projects a stale author CAS token as a controlled conflict', async () => {
    mocks.createAuthorRejectedRevision.mockRejectedValue(
      new WorkshopReviewError(
        'REVIEW_REVISION_CONFLICT',
        'The author rejection CAS token is stale',
      ),
    );

    const response = await createAuthorRejectedRevisionHttpHandler(
      request(),
      Promise.resolve({ submissionId }),
    );

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'REVIEW_REVISION_CONFLICT' },
    });
  });

  it('answers a full Draft quota with its own status and code', async () => {
    mocks.createAuthorRejectedRevision.mockRejectedValue(
      new WorkshopAuthoringError('MUTABLE_DRAFT_QUOTA_EXCEEDED', 'quota'),
    );

    const response = await createAuthorRejectedRevisionHttpHandler(request(), Promise.resolve({ submissionId }));

    expect(response.status).toBe(413);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'MUTABLE_DRAFT_QUOTA_EXCEEDED' } });
  });
});
