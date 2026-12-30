import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  reviewDecidedItemSchemaV1,
  WorkshopReviewError,
  type ReviewDecisionsTransportV1,
  type ReviewQueueTransportV1,
} from '@daoyuan/review/domain';
import { ReviewDecisionAnalysisRejectedError } from '@daoyuan/review/server/decision-participant';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  browserMutationRequest,
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment as environment,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest as request,
  type MutationHeaders,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

const mocks = vi.hoisted(() => ({
  hasWorkshopSession: vi.fn(),
  withReadOnlyActor: vi.fn(),
  withMutationActor: vi.fn(),
  listQueue: vi.fn(),
  listDecisions: vi.fn(),
  getSubmission: vi.fn(),
  getSubmissionSection: vi.fn(),
  getSubmissionReadme: vi.fn(),
  openSubmissionEntry: vi.fn(),
  getDiff: vi.fn(),
  openDiffChange: vi.fn(),
  submitDecision: vi.fn(),
  readSubmissionAccess: vi.fn(),
  readSubmissionAsset: vi.fn(),
  openPreview: vi.fn(),
  renewPresence: vi.fn(),
  leavePresence: vi.fn(),
  reportFailure: vi.fn(),
}));

vi.mock('@daoyuan/workshop-observability/server/reporter', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-observability/server/reporter')>(),
  reportWorkshopFailure: mocks.reportFailure,
}));

vi.mock('@daoyuan/workshop-governance/identity/server/read-only-identity', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-governance/identity/server/read-only-identity')>(),
  hasWorkshopSession: mocks.hasWorkshopSession,
}));

vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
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

vi.mock('@/platform/review/decision-runtime', () => ({
  submitWorkshopReviewDecision: mocks.submitDecision,
}));

vi.mock('@/platform/review/read-runtime', () => ({
  workshopReviewReadOperations: {
    listQueue: mocks.listQueue,
    listDecisions: mocks.listDecisions,
    getSubmission: mocks.getSubmission,
    getSubmissionSection: mocks.getSubmissionSection,
    getSubmissionReadme: mocks.getSubmissionReadme,
    openSubmissionEntry: mocks.openSubmissionEntry,
    getSubmissionStyle: vi.fn(),
    getDiff: mocks.getDiff,
    openDiffChange: mocks.openDiffChange,
    getRejection: vi.fn(),
  },
}));

vi.mock('@daoyuan/review/server/drizzle-read-persistence', () => ({
  createDrizzleWorkshopReviewReadPersistence: () => ({
    readSubmissionAccess: mocks.readSubmissionAccess,
  }),
}));

vi.mock('@daoyuan/review/server/drizzle-asset-persistence', () => ({
  createDrizzleWorkshopReviewAssetPersistence: () => ({
    readSubmissionAsset: mocks.readSubmissionAsset,
  }),
}));

vi.mock('@daoyuan/review/server/asset-preview', () => ({
  createWorkshopReviewAssetPreviewPort: () => ({ open: mocks.openPreview }),
}));

vi.mock('@daoyuan/review/server/presence', () => ({
  createDrizzleWorkshopReviewPresenceOperations: () => ({
    renew: mocks.renewPresence,
    leave: mocks.leavePresence,
  }),
}));

vi.mock('#workshop/provider/blob-read', () => ({
  createWorkshopBlobReadPlatform: () => ({ kind: 'read-only-blob-platform' }),
}));

import { workshopReviewAssetPreviewHttpHandler } from './asset-preview-handler';
import { workshopReviewDecisionHttpHandler } from './decision-handler';
import { workshopReviewPresenceHttpHandlers } from './presence-handler';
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
const queue: ReviewQueueTransportV1 = {
  allowedPackageTypes: ['mod'],
  lanes: { waiting: 0, overdue: 0, stale: 0, scripts: 0 },
  items: [],
  unavailable: [],
  nextCursor: null,
};
const transaction = { active: false };

const decisionPath = `/workshop/api/review/submissions/${ids.submissionId}/decisions`;
const presencePath = `/workshop/api/review/submissions/${ids.submissionId}/presence`;
const approveCommand = Object.freeze({
  mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
  action: 'approve',
  note: null,
} as const);

function mutationRequest(pathname: string, data: unknown): Request {
  return jsonMutationRequest(pathname, { schemaVersion: 1, data });
}

function presenceRequest(
  method: 'PUT' | 'DELETE',
  options: Readonly<{ headers?: MutationHeaders; body?: string }> = {},
): Request {
  return browserMutationRequest(presencePath, { method, ...options });
}

function submissionParameters() {
  return Promise.resolve({ submissionId: ids.submissionId });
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
      result: outcome.value,
    };
  });
  mocks.listQueue.mockResolvedValue(queue);
  mocks.listDecisions.mockResolvedValue({ allowedPackageTypes: ['mod'], items: [], unavailable: [], nextCursor: null });
});

afterEach(() => {
  transaction.active = false;
  vi.unstubAllEnvs();
});

describe.each([
  ['the decision', () => mutationRequest(decisionPath, approveCommand), workshopReviewDecisionHttpHandler],
  ['the presence renewal', () => presenceRequest('PUT'), workshopReviewPresenceHttpHandlers.renew],
  ['the presence leave', () => presenceRequest('DELETE'), workshopReviewPresenceHttpHandlers.leave],
  [
    'the asset preview',
    () => request(`/workshop/api/review/submissions/${ids.submissionId}/assets/${ids.assetId}/preview`),
    workshopReviewAssetPreviewHttpHandler,
  ],
  [
    'the submission detail',
    () => request(`/workshop/api/review/submissions/${ids.submissionId}`),
    workshopReviewReadHttpHandlers.getSubmission,
  ],
] as const)('Workshop review zone gate for %s', (_name, buildRequest, handler) => {
  it('fails closed before observing params, bodies, or identity', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    const params = unobservedParams();
    const request = buildRequest();

    const response = await handler(request, params);

    await expectRefusedBeforeInput(response, { request, params }, 404, 'NOT_FOUND', {
      outcomeUnknown: false,
    });
    expect(mocks.withMutationActor).not.toHaveBeenCalled();
    expect(mocks.withReadOnlyActor).not.toHaveBeenCalled();
  });
});

describe('Workshop review HTTP handlers', () => {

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
    expectPrivateNoStore(queueResponse);
    expect(mocks.listQueue).toHaveBeenCalledWith(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageType: 'mod', lane: 'all', cursor: null, limit: 1 } },
    );
    expect(sectionResponse.status).toBe(200);
    expect(await sectionResponse.json()).toEqual({ schemaVersion: 3, data: section });
  });
  it('serves a strict no-store list of recent decisions', async () => {
    const response = await workshopReviewReadHttpHandlers.listDecisions(
      request('/workshop/api/review/decisions?packageType=mod'),
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      data: { allowedPackageTypes: ['mod'], items: [], unavailable: [], nextCursor: null },
    });
    expectPrivateNoStore(response);
    expect(mocks.listDecisions).toHaveBeenCalledWith(
      actor,
      transaction,
      { schemaVersion: 1, data: { packageType: 'mod', cursor: null, limit: 30 } },
    );
    const invalid = await workshopReviewReadHttpHandlers.listDecisions(
      request('/workshop/api/review/decisions?lane=overdue'),
    );
    expect(invalid.status).toBe(400);
  });

  it('sends a Decided page as read, without decoding its rows again, and reports its unverifiable rows', async () => {
    const decisions = {
      allowedPackageTypes: ['mod'],
      items: [{
        decisionId: '01890d57-02d8-7cc1-98a1-123456789a06',
        submissionId: ids.submissionId,
        packageId: `mod:${publisherId}.snow`,
        packageType: 'mod',
        version: '1.0.0',
        displayName: 'Snow',
        publisher: { publisherId, displayName: 'Snow Studio', username: 'snow' },
        outcome: 'approved',
        decidedAt: '2026-07-19T00:00:00.000Z',
        reviewer: { publisherId, displayName: 'Snow Studio', username: 'snow' },
      }],
      unavailable: [{
        decisionId: '01890d57-02d8-7cc1-98a1-123456789a07',
        submissionId: '01890d57-02d8-7cc1-98a1-123456789a08',
        decidedAt: '2026-07-18T00:00:00.000Z',
      }],
      nextCursor: null,
    } satisfies ReviewDecisionsTransportV1;
    mocks.listDecisions.mockResolvedValue(decisions);
    const item = (reviewDecidedItemSchemaV1 as unknown as { _zod: { run: (...parameters: unknown[]) => unknown } })._zod;
    const run = item.run;
    const runs = vi.fn((...parameters: unknown[]) => run.apply(item, parameters));
    item.run = runs;
    const decisionsRequest = request('/workshop/api/review/decisions');
    try {
      const response = await workshopReviewReadHttpHandlers.listDecisions(decisionsRequest);
      expect(response.status).toBe(200);
      await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: decisions });
      expectPrivateNoStore(response);
    } finally {
      item.run = run;
    }
    expect(runs).not.toHaveBeenCalled();
    expect(mocks.reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'REVIEW_DATA_INTEGRITY_FAILED' }),
      expect.objectContaining({ level: 'warning', subsystem: 'review', operation: 'list_decisions' }),
      decisionsRequest,
    );
  });

  it('reports the unverifiable rows of a queue page it serves', async () => {
    const unavailableQueue = {
      ...queue,
      unavailable: [{ submissionId: ids.submissionId, submittedAt: '2026-07-19T00:00:00.000Z' }],
    };
    mocks.listQueue.mockResolvedValue(unavailableQueue);
    const queueRequest = request('/workshop/api/review/submissions');

    const response = await workshopReviewReadHttpHandlers.listQueue(queueRequest);

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: unavailableQueue });
    expect(mocks.reportFailure).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'REVIEW_DATA_INTEGRITY_FAILED' }),
      expect.objectContaining({ level: 'warning', subsystem: 'review', operation: 'list_queue' }),
      queueRequest,
    );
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
    expectPrivateNoStore(response);
    expect(await response.json()).toEqual({ schemaVersion: 3, data: section });
    expect(mocks.getSubmissionSection.mock.calls[0]?.at(-1)).toEqual({ kind: 'opening-preset', entryId });
  });

  it('reauthorizes raw source GET and HEAD with private sandbox headers', async () => {
    mocks.getSubmissionReadme.mockResolvedValue('# Snow');
    mocks.openSubmissionEntry.mockResolvedValue(async () => ({
      contentVersion: 2,
      entryId: ids.entryId,
      type: 'worldbook',
      content: { name: 'Snow' },
    }));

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

    expect(await readme.text()).toBe('# Snow');
    expect(readme.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(await entry.json()).toEqual({
      schemaVersion: 3,
      data: { contentVersion: 2, entryId: ids.entryId, type: 'worldbook', content: { name: 'Snow' } },
    });
    expect(mocks.withReadOnlyActor).toHaveBeenCalledTimes(2);
  });

});

describe('Workshop review request transaction boundaries', () => {
  it('projects the browser-safe diff through the DB-only read operation', async () => {
    const packageName = `${publisherId}.snow`;
    const diff = {
      contentVersion: 2 as const,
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
    // A diff without replacements, names or conversions states none.
    expect(await response.json()).toEqual({
      schemaVersion: 2, data: { ...diff, replacements: [], entryLabels: {}, conversions: [] },
    });
    expect(mocks.getDiff).toHaveBeenCalledWith(actor, transaction, ids.submissionId);
  });

  it('reads an opened diff change after its transaction', async () => {
    const change = { kind: 'text' as const, path: 'README.md' as const, before: null, after: '# Snow' };
    mocks.openDiffChange.mockResolvedValue(async () => change);
    const path = `/workshop/api/review/submissions/${ids.submissionId}/diff/change`;

    const response = await workshopReviewReadHttpHandlers.getDiffChange(request(`${path}?path=README.md`), submissionParameters());
    expect(await response.json()).toEqual({ schemaVersion: 1, data: change });
    expect(mocks.openDiffChange).toHaveBeenCalledWith(actor, transaction, ids.submissionId, { path: 'README.md' });

    const invalid = await workshopReviewReadHttpHandlers.getDiffChange(request(`${path}?path=..%2Fsecret`), submissionParameters());
    expect(invalid.status).toBe(400);
  });

  it('answers a decision with its transport projection and replay status', async () => {
    const decision = {
      reviewer: { role: 'moderator' as const },
      decidedAt: '2026-07-19T00:10:00.000Z',
      outcome: 'approved' as const,
      note: null,
      releasePublication: {
        releasePublicationId: ids.publicationId,
        status: 'pending' as const,
      },
    };
    const command = approveCommand;
    mocks.submitDecision.mockResolvedValueOnce({ value: decision, decision, changed: true });
    const decisionRequest = mutationRequest(decisionPath, command);

    const created = await workshopReviewDecisionHttpHandler(
      decisionRequest,
      submissionParameters(),
    );

    expect(created.status).toBe(201);
    expect(await created.json()).toMatchObject({
      schemaVersion: 2,
      data: { reviewer: { role: 'moderator' } },
    });
    expect(mocks.submitDecision).toHaveBeenCalledWith(
      expect.objectContaining({ withMutationActor: mocks.withMutationActor }),
      decisionRequest,
      { submissionId: ids.submissionId, ...command },
      expect.anything(),
    );

    mocks.submitDecision.mockResolvedValueOnce({ value: decision, decision, changed: false });
    const replay = await workshopReviewDecisionHttpHandler(
      mutationRequest(decisionPath, command),
      submissionParameters(),
    );
    expect(replay.status).toBe(200);
  });

  it('forwards the analysis view token and rejects one the analysis cannot match', async () => {
    const command = {
      mutationToken: `review_cas_v1_${'c'.repeat(43)}`,
      analysisViewToken: `script_review_view_v1_${'d'.repeat(43)}`,
      action: 'reject',
      reason: 'Needs changes',
      feedback: [],
    } as const;
    mocks.submitDecision.mockRejectedValueOnce(new ReviewDecisionAnalysisRejectedError());
    const decisionRequest = mutationRequest(decisionPath, command);

    const response = await workshopReviewDecisionHttpHandler(decisionRequest, submissionParameters());

    expect(mocks.submitDecision).toHaveBeenCalledWith(
      expect.anything(),
      decisionRequest,
      { submissionId: ids.submissionId, ...command },
      expect.anything(),
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      data: { code: 'INVALID_REQUEST', outcomeUnknown: false },
    });
  });

  it('marks a committed decision with an unknown start outcome without leaking details', async () => {
    mocks.submitDecision.mockRejectedValueOnce(
      new WorkshopMutationOutcomeUnknownError(new Error('private provider detail')),
    );

    const response = await workshopReviewDecisionHttpHandler(
      mutationRequest(decisionPath, approveCommand),
      submissionParameters(),
    );

    expect(response.status).toBe(503);
    const body = await response.text();
    expect(JSON.parse(body)).toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });
    expect(body).not.toContain('private provider detail');
  });

  it('conceals DLC asset previews from a MOD-only reviewer before reading storage', async () => {
    mocks.readSubmissionAccess.mockResolvedValue({
      ok: true,
      value: { queueItem: { submissionId: ids.submissionId, packageType: 'dlc' } },
    });

    const response = await workshopReviewAssetPreviewHttpHandler(
      request(`/workshop/api/review/submissions/${ids.submissionId}/assets/${ids.assetId}/preview`),
      Promise.resolve({ submissionId: ids.submissionId, assetId: ids.assetId }),
    );

    expect(response.status).toBe(404);
    expect((await response.json()).data.code).toBe('SUBMISSION_NOT_FOUND');
    expect(mocks.readSubmissionAsset).not.toHaveBeenCalled();
    expect(mocks.openPreview).not.toHaveBeenCalled();
  });

  it('closes the identity transaction before Blob I/O and preserves backpressure', async () => {
    const byteLength = 8 * 1024 * 1024;
    const chunk = new Uint8Array(64 * 1024).fill(7);
    let pullCount = 0;
    const cancel = vi.fn();
    mocks.readSubmissionAccess.mockImplementation(async () => {
      expect(transaction.active).toBe(true);
      return {
        ok: true,
        value: { queueItem: { submissionId: ids.submissionId, packageType: 'mod' } },
      };
    });
    mocks.readSubmissionAsset.mockImplementation(async (_transaction, submission) => {
      expect(transaction.active).toBe(true);
      expect(submission.queueItem.submissionId).toBe(ids.submissionId);
      return { ok: true, value: { source: { kind: 'test' } } };
    });
    mocks.openPreview.mockImplementation(async () => {
      expect(transaction.active).toBe(false);
      return {
        stream: new ReadableStream<Uint8Array>({
          pull(controller) {
            if (pullCount * chunk.byteLength >= byteLength) {
              controller.close();
              return;
            }
            pullCount += 1;
            controller.enqueue(chunk);
          },
          cancel,
        }, { highWaterMark: 0 }),
        metadata: { size: byteLength, contentType: 'image/webp' },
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
    expect(mocks.readSubmissionAccess).toHaveBeenCalledOnce();
    expectPrivateNoStore(response);
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe(String(byteLength));
    expect(pullCount).toBe(0);
    const reader = response.body!.getReader();
    expect((await reader.read()).value).toEqual(chunk);
    expect(pullCount).toBe(1);
    await reader.cancel();
    expect(cancel).toHaveBeenCalledOnce();
  });
});


describe('review detail initial-section query', () => {
  it('accepts the opt-in while preserving ordinary detail requests', async () => {
    mocks.getSubmission.mockRejectedValue(new WorkshopReviewError(
      'SUBMISSION_NOT_FOUND', 'Submission not found',
    ));
    for (const suffix of ['', '?include=initial-sections']) {
      const response = await workshopReviewReadHttpHandlers.getSubmission(
        request(`/workshop/api/review/submissions/${ids.submissionId}${suffix}`),
        submissionParameters(),
      );
      expect(response.status).toBe(404);
      expect((await response.json()).data.code).toBe('SUBMISSION_NOT_FOUND');
    }
  });

  it.each([
    '?include=all', '?include=initial-sections&include=initial-sections',
    '?include=initial-sections&unknown=value',
  ])('rejects unsupported detail query %s', async (query) => {
    const response = await workshopReviewReadHttpHandlers.getSubmission(
      request(`/workshop/api/review/submissions/${ids.submissionId}${query}`),
      submissionParameters(),
    );
    expect(response.status).toBe(400);
    expect((await response.json()).data.code).toBe('INVALID_REQUEST');
  });
});

describe('Workshop review presence handlers', () => {
  it('renews the viewer and names the other reviewers in a private response', async () => {
    const others = [{ publisherId, displayName: '墨轩', username: 'moxuan' }];
    mocks.renewPresence.mockResolvedValueOnce({ others });

    const response = await workshopReviewPresenceHttpHandlers.renew(
      presenceRequest('PUT'),
      submissionParameters(),
    );

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: { others } });
    expect(mocks.renewPresence).toHaveBeenCalledWith(actor, transaction, ids.submissionId);
  });

  it('leaves without a body', async () => {
    const response = await workshopReviewPresenceHttpHandlers.leave(
      presenceRequest('DELETE'),
      submissionParameters(),
    );

    expect(response.status).toBe(204);
    expect(mocks.leavePresence).toHaveBeenCalledWith(actor, transaction, ids.submissionId);
  });

  it.each(crossSiteMutationHeaders)('rejects a heartbeat with %s', async (_label, headers) => {
    const response = await workshopReviewPresenceHttpHandlers.renew(
      presenceRequest('PUT', { headers }),
      submissionParameters(),
    );

    expect(response.status).toBe(403);
    expect(mocks.renewPresence).not.toHaveBeenCalled();
  });

  it('rejects a heartbeat with a body', async () => {
    const response = await workshopReviewPresenceHttpHandlers.renew(
      presenceRequest('PUT', { body: '{}' }),
      submissionParameters(),
    );

    expect(response.status).toBe(400);
    expect(mocks.renewPresence).not.toHaveBeenCalled();
  });

  it('hides a submission the reviewer cannot see', async () => {
    mocks.renewPresence.mockRejectedValueOnce(new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'hidden'));

    const response = await workshopReviewPresenceHttpHandlers.renew(
      presenceRequest('PUT'),
      submissionParameters(),
    );

    expect(response.status).toBe(404);
  });
});
