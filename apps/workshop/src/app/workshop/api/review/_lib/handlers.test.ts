import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { ReviewQueueTransportV1 } from '@/modules/review/domain';

const mocks = vi.hoisted(() => ({
  hasWorkshopSession: vi.fn(),
  withReadOnlyActor: vi.fn(),
  withMutationActor: vi.fn(),
  listQueue: vi.fn(),
  getSubmissionSection: vi.fn(),
  getSubmissionReadme: vi.fn(),
  getSubmissionEntry: vi.fn(),
  getDiff: vi.fn(),
  decide: vi.fn(),
  dispatch: vi.fn(),
  readSubmission: vi.fn(),
  requireVisibleReviewAccess: vi.fn(),
  readSubmissionAsset: vi.fn(),
  openPreview: vi.fn(),
}));

vi.mock('@/modules/identity/server/request-actor', () => ({
  hasWorkshopSession: mocks.hasWorkshopSession,
}));

vi.mock('@/modules/identity/server/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: {
    readActor: vi.fn(),
    withReadOnlyActor: mocks.withReadOnlyActor,
  },
}));

vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({
    withMutationActor: mocks.withMutationActor,
  }),
}));

vi.mock('@/modules/review/server/read-operations', () => ({
  workshopReviewReadOperations: {
    listQueue: mocks.listQueue,
    getSubmission: vi.fn(),
    getSubmissionSection: mocks.getSubmissionSection,
    getSubmissionReadme: mocks.getSubmissionReadme,
    getSubmissionEntry: mocks.getSubmissionEntry,
    getSubmissionStyle: vi.fn(),
    getDiff: mocks.getDiff,
    getRejection: vi.fn(),
  },
}));

vi.mock('@/modules/review/server/decision-operation', () => ({
  decideWorkshopReviewSubmission: mocks.decide,
}));

vi.mock('@/platform/providers/workflow-dispatch-runtime', () => ({
  getWorkshopWorkflowDispatchService: () => ({ dispatch: mocks.dispatch }),
}));

vi.mock('@/modules/review/server/drizzle-read-persistence', () => ({
  createDrizzleWorkshopReviewReadPersistence: () => ({
    readSubmission: mocks.readSubmission,
  }),
}));

vi.mock('@/modules/review/server/drizzle-asset-persistence', () => ({
  createDrizzleWorkshopReviewAssetPersistence: () => ({
    readSubmissionAsset: mocks.readSubmissionAsset,
  }),
}));

vi.mock('@/modules/review/server/review-access', () => ({
  readReviewSubmission: mocks.readSubmission,
  requireVisibleReviewAccess: mocks.requireVisibleReviewAccess,
  unwrapReviewPersistence: (result: { ok: boolean; value?: unknown; code?: string }) => {
    if (!result.ok) throw new Error(result.code ?? 'review persistence failure');
    return result.value;
  },
}));

vi.mock('@/modules/review/server/asset-preview', () => ({
  createWorkshopReviewAssetPreviewPort: () => ({ open: mocks.openPreview }),
}));

vi.mock('#workshop/provider/blob-read', () => ({
  createWorkshopBlobReadPlatform: () => ({ kind: 'read-only-blob-platform' }),
}));

import { workshopReviewAssetPreviewHttpHandler } from './asset-preview-handler';
import { workshopReviewDecisionHttpHandler } from './decision-handler';
import { workshopReviewReadHttpHandlers } from './read-handlers';

const ids = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  publicationId: '01890d57-02d8-7cc1-98a1-123456789a02',
  assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a03',
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a04',
};
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789a05',
  publisherId,
  status: 'active',
  roles: ['moderator'],
};
const environment = {
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: 'https://daoyuan.example',
};
const queue: ReviewQueueTransportV1 = {
  allowedPackageTypes: ['mod'],
  items: [],
  nextCursor: null,
};
const transaction = { active: false };

function request(pathname: string, init: RequestInit = {}): Request {
  return new Request(`https://daoyuan.example${pathname}`, init);
}

function mutationRequest(pathname: string, data: unknown): Request {
  return request(pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://daoyuan.example',
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

function submissionParameters() {
  return Promise.resolve({ submissionId: ids.submissionId });
}

function expectPrivateResponse(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
  mocks.hasWorkshopSession.mockResolvedValue(false);
  mocks.withReadOnlyActor.mockImplementation(async (
    _request: Request,
    operation: (viewer: WorkshopActor, value: typeof transaction) => Promise<unknown>,
  ) => {
    transaction.active = true;
    try {
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: await operation(actor, transaction),
      };
    } finally {
      transaction.active = false;
    }
  });
  mocks.withMutationActor.mockImplementation(async (
    _request: Request,
    operation: (viewer: WorkshopActor, value: typeof transaction) => Promise<{
      status: 'commit';
      value: unknown;
    }>,
  ) => {
    transaction.active = true;
    const outcome = await operation(actor, transaction);
    transaction.active = false;
    return {
      actor,
      created: false,
      lookupKeyRotated: false,
      result: outcome.value,
    };
  });
  mocks.listQueue.mockResolvedValue(queue);
  mocks.dispatch.mockResolvedValue({ claimed: true, acknowledged: true });
});

afterEach(() => {
  transaction.active = false;
  vi.unstubAllEnvs();
});

describe('Workshop review HTTP handlers', () => {
  it('fails closed before observing params or mutation bodies', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = mutationRequest(
      `/workshop/api/review/submissions/${ids.submissionId}/decisions`,
      {
        mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
        action: 'approve',
        note: null,
      },
    );

    const response = await workshopReviewDecisionHttpHandler(
      bodyRequest,
      rejectedParams,
    );
    rejectedParams.catch(() => undefined);

    expect(response.status).toBe(404);
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(mocks.withMutationActor).not.toHaveBeenCalled();
  });

  it('distinguishes a missing verified session from a verified account without access', async () => {
    mocks.withReadOnlyActor.mockResolvedValue(null);
    const queueRequest = request('/workshop/api/review/submissions');

    const unauthenticated = await workshopReviewReadHttpHandlers.listQueue(queueRequest);
    expect(unauthenticated.status).toBe(401);

    mocks.hasWorkshopSession.mockResolvedValue(true);
    const forbidden = await workshopReviewReadHttpHandlers.listQueue(queueRequest);
    expect(forbidden.status).toBe(403);
    expect(mocks.listQueue).not.toHaveBeenCalled();
  });

  it('serves a strict no-store queue and one section without building detail', async () => {
    const section = {
      kind: 'readme' as const,
      preview: '# Snow',
      sourceByteLength: 6,
      truncated: false,
    };
    mocks.getSubmissionSection.mockResolvedValue(section);

    const queueResponse = await workshopReviewReadHttpHandlers.listQueue(
      request('/workshop/api/review/submissions?packageType=mod&limit=1'),
    );
    const sectionResponse = await workshopReviewReadHttpHandlers.getSubmissionSection(
      request(`/workshop/api/review/submissions/${ids.submissionId}/section?section=readme`),
      submissionParameters(),
    );

    expect(queueResponse.status).toBe(200);
    expect(await queueResponse.json()).toEqual({ schemaVersion: 1, data: queue });
    expectPrivateResponse(queueResponse);
    expect(mocks.listQueue).toHaveBeenCalledWith(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageType: 'mod', cursor: null, limit: 1 } },
    );
    expect(sectionResponse.status).toBe(200);
    expect(await sectionResponse.json()).toEqual({ schemaVersion: 2, data: section });
    expect(mocks.getSubmissionSection).toHaveBeenCalledOnce();
  });
  it('serves the complete opening-preset section through the existing protected no-store route', async () => {
    const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789af1';
    const section = { kind: 'opening-preset', entryId, preset: { displayName: '青丘', scope: 'partial', values: { protagonist: { race: '狐族' } } } };
    mocks.getSubmissionSection.mockResolvedValue(section);
    const response = await workshopReviewReadHttpHandlers.getSubmissionSection(
      request(`/workshop/api/review/submissions/${ids.submissionId}/section?section=opening-preset&entryId=${entryId}`),
      Promise.resolve({ submissionId: ids.submissionId }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toContain('no-store');
    expect(await response.json()).toEqual({ schemaVersion: 2, data: section });
    expect(mocks.getSubmissionSection.mock.calls[0]?.at(-1)).toEqual({ kind: 'opening-preset', entryId });
  });

  it('reauthorizes raw source GET and HEAD with private sandbox headers', async () => {
    mocks.getSubmissionReadme.mockResolvedValue('# Snow');
    mocks.getSubmissionEntry.mockResolvedValue({
      entryId: ids.entryId,
      type: 'worldbook',
      content: { name: 'Snow' },
    });

    const readme = await workshopReviewReadHttpHandlers.getSubmissionReadme(
      request(`/workshop/api/review/submissions/${ids.submissionId}/readme`),
      submissionParameters(),
    );
    const entryParams = Promise.resolve({
      submissionId: ids.submissionId,
      entryId: ids.entryId,
    });
    const entry = await workshopReviewReadHttpHandlers.getSubmissionEntry(
      request(`/workshop/api/review/submissions/${ids.submissionId}/entries/${ids.entryId}`),
      entryParams,
    );
    const head = await workshopReviewReadHttpHandlers.getSubmissionEntry(
      request(`/workshop/api/review/submissions/${ids.submissionId}/entries/${ids.entryId}`, {
        method: 'HEAD',
      }),
      Promise.resolve({ submissionId: ids.submissionId, entryId: ids.entryId }),
    );

    expect(await readme.text()).toBe('# Snow');
    expect(readme.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await entry.json()).toEqual({
      schemaVersion: 1,
      data: { entryId: ids.entryId, type: 'worldbook', content: { name: 'Snow' } },
    });
    expect(head.status).toBe(200);
    expect(await head.text()).toBe('');
    expect(mocks.withReadOnlyActor).toHaveBeenCalledTimes(3);
  });

});

describe('Workshop review request transaction boundaries', () => {
  it('projects the browser-safe diff through the DB-only read operation', async () => {
    const packageName = `${publisherId}.snow`;
    const diff = {
      isInitialRelease: true,
      baselinePackage: null,
      currentPackage: {
        type: 'mod' as const,
        id: `mod:${packageName}`,
        name: packageName,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId,
      },
      packageChanges: [],
      relationChanges: [],
      entryChanges: [],
      assetChanges: [],
      readmeChange: null,
      styleChanges: [],
      summary: {
        packageFieldChanges: 0,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
      sections: {
        packageChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        relationChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        entryChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        entryFieldChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        valueChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        assetChanges: { totalCount: 0, visibleCount: 0, truncated: false },
        styleChanges: { totalCount: 0, visibleCount: 0, truncated: false },
      },
    };
    mocks.getDiff.mockResolvedValue(diff);

    const response = await workshopReviewReadHttpHandlers.getDiff(
      request(`/workshop/api/review/submissions/${ids.submissionId}/diff`),
      submissionParameters(),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: diff });
    expect(mocks.getDiff).toHaveBeenCalledWith(actor, transaction, ids.submissionId);
  });

  it('commits approval before dispatch', async () => {
    const events: string[] = [];
    mocks.withMutationActor.mockImplementation(async (
      _request: Request,
      operation: (viewer: WorkshopActor, value: typeof transaction) => Promise<{
        status: 'commit';
        value: unknown;
      }>,
    ) => {
      events.push('transaction:start');
      transaction.active = true;
      const outcome = await operation(actor, transaction);
      transaction.active = false;
      events.push('transaction:commit');
      return { actor, result: outcome.value };
    });
    const decision = {
      reviewer: { role: 'moderator' as const, label: '审核员' as const },
      decidedAt: '2026-07-19T00:10:00.000Z',
      outcome: 'approved' as const,
      note: null,
      releasePublication: {
        releasePublicationId: ids.publicationId,
        status: 'pending' as const,
      },
    };
    mocks.decide.mockImplementation(async () => {
      expect(transaction.active).toBe(true);
      events.push('decision:persist');
      return { value: decision, decision, changed: true };
    });
    mocks.dispatch.mockImplementation(async () => {
      expect(transaction.active).toBe(false);
      events.push('workflow:dispatch');
      return { claimed: true, acknowledged: true };
    });
    const decisionRequest = mutationRequest(
      `/workshop/api/review/submissions/${ids.submissionId}/decisions`,
      {
        mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
        action: 'approve',
        note: null,
      },
    );

    const created = await workshopReviewDecisionHttpHandler(
      decisionRequest,
      submissionParameters(),
    );

    expect(created.status).toBe(201);
    expect(events).toEqual([
      'transaction:start',
      'decision:persist',
      'transaction:commit',
      'workflow:dispatch',
    ]);
    expect(mocks.dispatch).toHaveBeenCalledOnce();
  });

  it('re-drives fenced dispatch when an approval replay follows an unknown outcome', async () => {
    const decision = {
      reviewer: { role: 'moderator' as const, label: '审核员' as const },
      decidedAt: '2026-07-19T00:10:00.000Z',
      outcome: 'approved' as const,
      note: null,
      releasePublication: {
        releasePublicationId: ids.publicationId,
        status: 'pending' as const,
      },
    };
    mocks.decide.mockResolvedValue({ value: decision, decision, changed: true });
    mocks.dispatch.mockRejectedValueOnce(new Error('private provider detail'));

    const response = await workshopReviewDecisionHttpHandler(
      mutationRequest(
        `/workshop/api/review/submissions/${ids.submissionId}/decisions`,
        {
          mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
          action: 'approve',
          note: null,
        },
      ),
      submissionParameters(),
    );

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });

    mocks.decide.mockResolvedValue({ value: decision, decision, changed: false });
    const replay = await workshopReviewDecisionHttpHandler(
      mutationRequest(
        `/workshop/api/review/submissions/${ids.submissionId}/decisions`,
        {
          mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
          action: 'approve',
          note: null,
        },
      ),
      submissionParameters(),
    );

    expect(replay.status).toBe(200);
    expect(mocks.dispatch).toHaveBeenCalledTimes(2);
    expect(mocks.dispatch).toHaveBeenNthCalledWith(2, {
      kind: 'publication',
      releasePublicationId: ids.publicationId,
    });
  });

  it('closes the identity transaction before Blob I/O and cancels invalid streams', async () => {
    mocks.readSubmission.mockImplementation(async () => {
      expect(transaction.active).toBe(true);
      return { queueItem: { submissionId: ids.submissionId } };
    });
    mocks.readSubmissionAsset.mockImplementation(async () => {
      expect(transaction.active).toBe(true);
      return { ok: true, value: { source: { kind: 'test' } } };
    });
    mocks.openPreview.mockImplementation(async () => {
      expect(transaction.active).toBe(false);
      return {
        stream: new Blob([new Uint8Array([1, 2, 3, 4])]).stream(),
        metadata: { size: 4, contentType: 'image/webp' },
      };
    });
    const previewParams = Promise.resolve({
      submissionId: ids.submissionId,
      assetId: ids.assetId,
    });

    const response = await workshopReviewAssetPreviewHttpHandler(
      request(`/workshop/api/review/submissions/${ids.submissionId}/assets/${ids.assetId}/preview`),
      previewParams,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(
      new Uint8Array([1, 2, 3, 4]),
    );

    const cancel = vi.fn();
    mocks.openPreview.mockResolvedValue({
      stream: new ReadableStream({ cancel }),
      metadata: { size: 0, contentType: 'image/webp' },
    });
    const invalid = await workshopReviewAssetPreviewHttpHandler(
      request(`/workshop/api/review/submissions/${ids.submissionId}/assets/${ids.assetId}/preview`),
      Promise.resolve({ submissionId: ids.submissionId, assetId: ids.assetId }),
    );
    expect(invalid.status).toBe(503);
    expect(cancel).toHaveBeenCalledOnce();
  });
});
