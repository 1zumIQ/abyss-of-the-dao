import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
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
  return new Request(
    `https://daoyuan.example/workshop/api/authoring/submissions/${submissionId}/revision`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Origin: 'https://daoyuan.example',
        'Sec-Fetch-Site': 'same-origin',
      },
      body: JSON.stringify({
        schemaVersion: 1,
        data: { revisionCasToken },
      }),
    },
  );
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('PUBLIC_SITE_ORIGIN', 'https://daoyuan.example');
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
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = request();

    const response = await createAuthorRejectedRevisionHttpHandler(
      bodyRequest,
      rejectedParams,
    );
    rejectedParams.catch(() => undefined);

    expect(response.status).toBe(404);
    expect(bodyRequest.bodyUsed).toBe(false);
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
});
