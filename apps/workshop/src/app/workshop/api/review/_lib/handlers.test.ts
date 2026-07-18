import { describe, expect, it, jest } from '@jest/globals';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WorkshopReviewError,
  type ReviewDecisionReadModelV1,
  type ReviewDiffDataV1,
  type ReviewQueueReadModelV1,
} from '@/modules/review/domain';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import {
  createWorkshopReviewHttpHandlers,
  type WorkshopReviewRouteService,
} from './handlers';
import { encodeWorkshopReviewQueueCursor } from './query';

const ids = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  otherSubmissionId: '01890d57-02d8-7cc1-98a1-123456789a02',
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789a03',
  workItemId: '01890d57-02d8-7cc1-98a1-123456789a04',
  snapshotId: '01890d57-02d8-7cc1-98a1-123456789a05',
  validationRunId: '01890d57-02d8-7cc1-98a1-123456789a06',
  claimId: '01890d57-02d8-7cc1-98a1-123456789a07',
  profileId: '01890d57-02d8-7cc1-98a1-123456789a08',
  decisionId: '01890d57-02d8-7cc1-98a1-123456789a09',
  publicationId: '01890d57-02d8-7cc1-98a1-123456789a0a',
  revisionWorkItemId: '01890d57-02d8-7cc1-98a1-123456789a0b',
  draftId: '01890d57-02d8-7cc1-98a1-123456789a0c',
  assetId: 'asset_01890d57-02d8-7cc1-98a1-123456789a0d',
};
const hash = 'a'.repeat(64);
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const packageName = `${publisherId}.snow`;
const packageId = `mod:${packageName}`;
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const queuePath = '/workshop/api/review/submissions';
const submissionPath = `${queuePath}/${ids.submissionId}`;
const claimPath = `${submissionPath}/claim`;
const decisionPath = `${submissionPath}/decisions`;
const diffPath = `/workshop/api/submissions/${ids.submissionId}/diff`;
const rejectionPath = `/workshop/api/submissions/${ids.submissionId}/rejection`;
const revisionPath = `/workshop/api/submissions/${ids.submissionId}/revisions`;
const previewPath = `${submissionPath}/assets/${ids.assetId}/preview`;

const lineage = {
  submissionId: ids.submissionId,
  packageRecordId: ids.packageRecordId,
  workItemId: ids.workItemId,
  snapshotId: ids.snapshotId,
  snapshotHash: hash,
  validationRunId: ids.validationRunId,
  rulesetVersion: 'workshop-v1',
  rulesetManifestHash: hash,
  reportHash: hash,
  contentHash: hash,
  packageId,
  version: '1.0.0',
};

const claim = {
  claimId: ids.claimId,
  claimedByProfileId: ids.profileId,
  claimGeneration: 1,
  claimedAt: '2026-07-19T00:00:00.000Z',
  expiresAt: '2026-07-19T00:05:00.000Z',
};

const queue: ReviewQueueReadModelV1 = {
  items: [{
    ...lineage,
    packageType: 'mod',
    displayName: 'Snow',
    ownerProfileId: ids.profileId,
    submittedAt: '2026-07-19T00:00:00.000Z',
    advisoryClaim: claim,
  }],
  nextCursor: {
    submittedAt: '2026-07-19T00:00:00.000Z',
    submissionId: ids.submissionId,
  },
};

const diff: ReviewDiffDataV1 = {
  isInitialRelease: true,
  baselinePackage: null,
  currentPackage: {
    type: 'mod',
    id: packageId,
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
};

const decision: ReviewDecisionReadModelV1 = {
  decisionId: ids.decisionId,
  ...lineage,
  reviewerProfileId: ids.profileId,
  reviewerEffectiveRole: 'moderator',
  detailsHash: hash,
  decidedAt: '2026-07-19T00:10:00.000Z',
  outcome: 'approved',
  note: null,
  releasePublication: {
    releasePublicationId: ids.publicationId,
    status: 'pending',
  },
};

const rejection = {
  decisionId: ids.decisionId,
  ...lineage,
  reason: 'Clarify the package summary.',
  feedback: [],
  decidedAt: '2026-07-19T00:10:00.000Z',
};

function request(pathname: string, init: RequestInit = {}): Request {
  return new Request(`https://daoyuan.example${pathname}`, init);
}

function jsonRequest(
  pathname: string,
  body: unknown,
  method = 'POST',
  headers: HeadersInit = {},
): Request {
  return request(pathname, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function submissionParameters(
  submissionId = ids.submissionId,
): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve({ submissionId });
}

function previewParameters(
  overrides: Partial<Readonly<{ submissionId: string; assetId: string }>> = {},
): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve({
    submissionId: ids.submissionId,
    assetId: ids.assetId,
    ...overrides,
  });
}

function serviceWith(
  overrides: Partial<WorkshopReviewRouteService> = {},
): WorkshopReviewRouteService {
  const unexpected = async (): Promise<never> => {
    throw new Error('Unexpected Workshop review request operation');
  };
  return {
    listQueue: unexpected,
    getSubmission: unexpected,
    acquireClaim: unexpected,
    releaseClaim: unexpected,
    decide: unexpected,
    getDiff: unexpected,
    getRejection: unexpected,
    createRejectedRevision: unexpected,
    getAssetPreview: unexpected,
    ...overrides,
  };
}

function expectPrivateResponse(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
  expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
  expect(response.headers.get('x-content-type-options')).toBe('nosniff');
  expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
}

describe('Workshop review HTTP handlers', () => {
  it('fails closed before observing params, bodies, or lazy services', async () => {
    const getRequestService = jest.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = jsonRequest(claimPath, {
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, expectedSnapshotHash: hash },
    });

    const response = await handlers.acquireClaim(bodyRequest, rejectedParams);

    expect(response.status).toBe(404);
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    expectPrivateResponse(response);
    await rejectedParams.catch(() => undefined);
  });

  it('lists a strict keyset page and passes an opaque cursor to the service', async () => {
    const listQueue = jest.fn<WorkshopReviewRouteService['listQueue']>(async () => queue);
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ listQueue }),
      environment,
    });
    const cursor = encodeWorkshopReviewQueueCursor(queue.nextCursor!);

    const response = await handlers.listQueue(request(
      `${queuePath}?packageType=mod&limit=30&cursor=${cursor}`,
    ));

    expect(response.status).toBe(200);
    expect(listQueue).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: { packageType: 'mod', limit: 30, cursor: queue.nextCursor },
      },
      environment,
    );
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: queue });
    expectPrivateResponse(response);
  });

  it.each([
    '?unexpected=value',
    '?limit=0',
    '?cursor=not+base64url',
  ])('rejects an invalid queue query without resolving services: %s', async (query) => {
    const getRequestService = jest.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });

    const response = await handlers.listQueue(request(`${queuePath}${query}`));

    expect(response.status).toBe(400);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('awaits and validates detail params before authenticating in the service', async () => {
    const getSubmission = jest.fn<WorkshopReviewRouteService['getSubmission']>(async (
      _request,
      command,
    ) => {
      expect(command).toEqual({
        schemaVersion: 1,
        data: { submissionId: ids.submissionId },
      });
      throw new WorkshopReviewError('SUBMISSION_NOT_FOUND', '/private/blob/path');
    });
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getSubmission }),
      environment,
    });

    const response = await handlers.getSubmission(
      request(submissionPath),
      Promise.resolve().then(() => ({ submissionId: ids.submissionId })),
    );
    const text = await response.text();

    expect(response.status).toBe(404);
    expect(getSubmission).toHaveBeenCalledTimes(1);
    expect(text).not.toContain('/private/blob/path');
    expectPrivateResponse(response);
  });

  it('treats malformed or rejected params and detail query keys as safe request errors', async () => {
    const getRequestService = jest.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });

    const malformed = await handlers.getSubmission(
      request(submissionPath),
      submissionParameters('not-a-submission-id'),
    );
    const rejected = await handlers.getSubmission(
      request(submissionPath),
      Promise.reject(new Error('/secret/param')),
    );
    const query = await handlers.getSubmission(
      request(`${submissionPath}?preview=true`),
      submissionParameters(),
    );

    expect(malformed.status).toBe(404);
    expect(rejected.status).toBe(404);
    expect(query.status).toBe(400);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each([true, false])('returns claim acquisition %s with create/replay status', async (changed) => {
    const acquireClaim = jest.fn<WorkshopReviewRouteService['acquireClaim']>(async () => ({
      value: { submissionId: ids.submissionId, advisoryClaim: claim },
      changed,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ acquireClaim }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { submissionId: ids.submissionId, expectedSnapshotHash: hash },
    };

    const response = await handlers.acquireClaim(
      jsonRequest(claimPath, command),
      submissionParameters(),
    );

    expect(response.status).toBe(changed ? 201 : 200);
    expect(acquireClaim).toHaveBeenCalledWith(
      expect.any(Request),
      command,
      environment,
    );
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, advisoryClaim: claim },
    });
  });

  it('releases the exact advisory claim with a bounded versioned DELETE body', async () => {
    const releaseClaim = jest.fn<WorkshopReviewRouteService['releaseClaim']>(async () => ({
      value: { submissionId: ids.submissionId, advisoryClaim: null },
      changed: true,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ releaseClaim }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        submissionId: ids.submissionId,
        claimId: ids.claimId,
        claimGeneration: 1,
      },
    };

    const response = await handlers.releaseClaim(
      jsonRequest(claimPath, command, 'DELETE'),
      submissionParameters(),
    );

    expect(response.status).toBe(200);
    expect(releaseClaim).toHaveBeenCalledWith(expect.any(Request), command, environment);
  });

  it('rejects mutation queries, path/body mismatches, media types, encodings, and size', async () => {
    const getRequestService = jest.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });
    const command = {
      schemaVersion: 1 as const,
      data: { submissionId: ids.otherSubmissionId, expectedSnapshotHash: hash },
    };
    const query = await handlers.acquireClaim(
      jsonRequest(`${claimPath}?force=true`, command),
      submissionParameters(),
    );
    const mismatch = await handlers.acquireClaim(
      jsonRequest(claimPath, command),
      submissionParameters(),
    );
    const media = await handlers.acquireClaim(
      request(claimPath, { method: 'POST', body: '{}' }),
      submissionParameters(),
    );
    const encoding = await handlers.acquireClaim(
      jsonRequest(claimPath, command, 'POST', { 'Content-Encoding': 'gzip' }),
      submissionParameters(),
    );
    const oversized = await handlers.acquireClaim(
      jsonRequest(claimPath, {
        ...command,
        data: { ...command.data, padding: 'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES) },
      }),
      submissionParameters(),
    );

    expect(query.status).toBe(400);
    expect(mismatch.status).toBe(400);
    expect(media.status).toBe(415);
    expect(encoding.status).toBe(415);
    expect(oversized.status).toBe(413);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each([true, false])('returns an immutable decision with create/replay status', async (changed) => {
    const decide = jest.fn<WorkshopReviewRouteService['decide']>(async () => ({
      value: decision,
      changed,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ decide }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        note: null,
      },
    };

    const response = await handlers.decide(
      jsonRequest(decisionPath, command),
      submissionParameters(),
    );

    expect(response.status).toBe(changed ? 201 : 200);
    expect(decide).toHaveBeenCalledWith(expect.any(Request), command, environment);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: decision });
  });

  it('accepts the strict rejection branch and rejects ambiguous decision bodies', async () => {
    const decide = jest.fn<WorkshopReviewRouteService['decide']>(async () => ({
      value: {
        decisionId: ids.decisionId,
        ...lineage,
        reviewerProfileId: ids.profileId,
        reviewerEffectiveRole: 'moderator' as const,
        detailsHash: hash,
        decidedAt: '2026-07-19T00:10:00.000Z',
        outcome: 'rejected' as const,
        reason: 'Needs revision.',
        feedback: [],
      },
      changed: true,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ decide }),
      environment,
    });
    const rejection = {
      schemaVersion: 1 as const,
      data: {
        submissionId: ids.submissionId,
        expectedSnapshotHash: hash,
        reason: 'Needs revision.',
        feedback: [],
      },
    };
    const accepted = await handlers.decide(
      jsonRequest(decisionPath, rejection),
      submissionParameters(),
    );
    const ambiguous = await handlers.decide(
      jsonRequest(decisionPath, {
        ...rejection,
        data: { ...rejection.data, note: null },
      }),
      submissionParameters(),
    );

    expect(accepted.status).toBe(201);
    expect(ambiguous.status).toBe(400);
    expect(decide).toHaveBeenCalledTimes(1);
  });

  it('serves the same strict diff projection to an authorized author or reviewer', async () => {
    const getDiff = jest.fn<WorkshopReviewRouteService['getDiff']>(async () => diff);
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getDiff }),
      environment,
    });

    const response = await handlers.getDiff(request(diffPath), submissionParameters());

    expect(response.status).toBe(200);
    expect(getDiff).toHaveBeenCalledWith(
      expect.any(Request),
      { schemaVersion: 1, data: { submissionId: ids.submissionId } },
      environment,
    );
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: diff });
    expectPrivateResponse(response);
  });

  it('returns an owner-safe rejection projection including an empty-feedback reason', async () => {
    const getRejection = jest.fn<WorkshopReviewRouteService['getRejection']>(
      async () => rejection,
    );
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getRejection }),
      environment,
    });

    const response = await handlers.getRejection(
      request(rejectionPath),
      submissionParameters(),
    );

    expect(response.status).toBe(200);
    expect(getRejection).toHaveBeenCalledWith(
      expect.any(Request),
      { schemaVersion: 1, data: { submissionId: ids.submissionId } },
      environment,
    );
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: rejection,
    });
    expectPrivateResponse(response);
  });

  it.each([true, false])('creates or replays a rejected revision with %s status', async (changed) => {
    const revision = {
      revisedFromSubmissionId: ids.submissionId,
      packageRecordId: ids.packageRecordId,
      workItemId: ids.revisionWorkItemId,
      draftId: ids.draftId,
      revision: 0 as const,
      reason: rejection.reason,
      feedback: [],
      createdAt: '2026-07-19T00:15:00.000Z',
    };
    const createRejectedRevision = jest.fn<
      WorkshopReviewRouteService['createRejectedRevision']
    >(async () => ({ value: revision, changed }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ createRejectedRevision }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { submissionId: ids.submissionId, expectedSnapshotHash: hash },
    };

    const response = await handlers.createRejectedRevision(
      jsonRequest(revisionPath, command),
      submissionParameters(),
    );

    expect(response.status).toBe(changed ? 201 : 200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: revision });
  });

  it('returns only verified preview bytes and security metadata', async () => {
    const bytes = new Uint8Array([0x52, 0x49, 0x46, 0x46]);
    const getAssetPreview = jest.fn<WorkshopReviewRouteService['getAssetPreview']>(
      async () => ({
        bytes,
        metadata: { size: bytes.byteLength, etag: 'verified-etag', contentType: 'image/webp' },
      }),
    );
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getAssetPreview }),
      environment,
    });

    const response = await handlers.getAssetPreview(
      request(previewPath),
      previewParameters(),
    );

    expect(response.status).toBe(200);
    expect(getAssetPreview).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: { submissionId: ids.submissionId, assetId: ids.assetId },
      },
      environment,
    );
    expect(response.headers.get('content-type')).toBe('image/webp');
    expect(response.headers.get('content-length')).toBe(String(bytes.byteLength));
    expect(response.headers.get('etag')).toBe('"verified-etag"');
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expectPrivateResponse(response);
    await expect(response.arrayBuffer()).resolves.toEqual(bytes.buffer);
  });

  it('fails closed when preview metadata does not match bytes', async () => {
    const getAssetPreview = jest.fn<WorkshopReviewRouteService['getAssetPreview']>(
      async () => ({
        bytes: new Uint8Array([1, 2, 3]),
        metadata: { size: 2, etag: 'private-pathname', contentType: 'image/webp' },
      }),
    );
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getAssetPreview }),
      environment,
    });

    const response = await handlers.getAssetPreview(
      request(previewPath),
      previewParameters(),
    );
    const text = await response.text();

    expect(response.status).toBe(503);
    expect(text).not.toContain('private-pathname');
    expectPrivateResponse(response);
  });

  it.each([
    ['SUBMISSION_NOT_FOUND', 404],
    ['SUBMISSION_NOT_REVIEWABLE', 409],
    ['SUBMISSION_ALREADY_DECIDED', 409],
    ['SUBMISSION_SNAPSHOT_CONFLICT', 409],
    ['REVIEW_FORBIDDEN', 403],
    ['REVIEW_DEPENDENCY_INVALID', 422],
    ['REVIEW_REVISION_CONFLICT', 409],
    ['REVIEW_CLAIM_CONFLICT', 409],
    ['REVIEW_DATA_INTEGRITY_FAILED', 503],
    ['REVIEW_INFRASTRUCTURE_FAILED', 503],
  ] as const)('maps %s to %s without leaking service details', async (code, status) => {
    const getDiff = jest.fn<WorkshopReviewRouteService['getDiff']>(async () => {
      throw new WorkshopReviewError(code, 'secret SQL /private/blob/path');
    });
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getDiff }),
      environment,
    });

    const response = await handlers.getDiff(request(diffPath), submissionParameters());
    const text = await response.text();

    expect(response.status).toBe(status);
    expect(text).toContain(code);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('/private/blob/path');
  });

  it('maps identity failures, unknown exceptions, and malformed results safely', async () => {
    const handlerFor = (getDiff: WorkshopReviewRouteService['getDiff']) =>
      createWorkshopReviewHttpHandlers({
        getRequestService: () => serviceWith({ getDiff }),
        environment,
      });

    const unauthenticated = await handlerFor(async () => {
      throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private cookie');
    }).getDiff(request(diffPath), submissionParameters());
    const banned = await handlerFor(async () => {
      throw new WorkshopIdentityError('PROFILE_BANNED', 'private moderation reason');
    }).getDiff(request(diffPath), submissionParameters());
    const unknown = await handlerFor(async () => {
      throw new Error('private internal exception');
    }).getDiff(request(diffPath), submissionParameters());
    const malformed = await handlerFor(async () => ({
      ...diff,
      summary: { ...diff.summary, assetChanges: 99 },
    })).getDiff(request(diffPath), submissionParameters());

    expect(unauthenticated.status).toBe(401);
    await expect(unauthenticated.text()).resolves.not.toContain('private cookie');
    expect(banned.status).toBe(403);
    await expect(banned.text()).resolves.not.toContain('moderation reason');
    expect(unknown.status).toBe(503);
    await expect(unknown.text()).resolves.not.toContain('internal exception');
    expect(malformed.status).toBe(503);
  });

  it('validates transport-only idempotency metadata before choosing a status', async () => {
    const acquireClaim = jest.fn<WorkshopReviewRouteService['acquireClaim']>(async () => ({
      value: { submissionId: ids.submissionId, advisoryClaim: claim },
      changed: 'yes',
    } as never));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ acquireClaim }),
      environment,
    });

    const response = await handlers.acquireClaim(
      jsonRequest(claimPath, {
        schemaVersion: 1,
        data: { submissionId: ids.submissionId, expectedSnapshotHash: hash },
      }),
      submissionParameters(),
    );

    expect(response.status).toBe(503);
  });
});
