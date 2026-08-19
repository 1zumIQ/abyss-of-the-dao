import { describe, expect, it, vi } from 'vitest';

import { WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES } from '@/modules/assets/domain';
import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WORKSHOP_REVIEW_BROWSER_RESPONSE_MAX_BYTES,
  WorkshopReviewError,
  type ReviewDecisionTransportV1,
  type ReviewDiffDataTransportV1,
  type ReviewQueueTransportV1,
  type ReviewSubmissionSectionTransportV1,
} from '@/modules/review/domain';
import {
  projectAuthorRejectedRevisionTransport,
  projectAuthorSubmissionRejectionTransport,
} from '@/modules/review/server';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import {
  createWorkshopReviewHttpHandlers,
  type WorkshopReviewRouteService,
} from './handlers';
import { WORKSHOP_REVIEW_RAW_JSON_STREAM_CHUNK_BYTES } from './http';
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
  entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789a0e',
};
const hash = 'a'.repeat(64);
const mutationToken = `review_cas_v1_${'c'.repeat(43)}`;
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const packageName = `${publisherId}.snow`;
const packageId = `mod:${packageName}`;
const publicSiteOrigin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: publicSiteOrigin,
});
const queuePath = '/workshop/api/review/submissions';
const submissionPath = `${queuePath}/${ids.submissionId}`;
const claimPath = `${submissionPath}/claim`;
const decisionPath = `${submissionPath}/decisions`;
const diffPath = `${submissionPath}/diff`;
const rejectionPath = `/workshop/api/authoring/submissions/${ids.submissionId}/rejection`;
const revisionPath = `/workshop/api/authoring/submissions/${ids.submissionId}/revision`;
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
  claimed: true,
  expiresAt: '2026-07-19T00:05:00.000Z',
  ownedByViewer: true,
  releaseToken: {
    claimId: ids.claimId,
    claimGeneration: 1,
  },
};

const unclaimed = {
  claimed: false,
  expiresAt: null,
  ownedByViewer: false,
  releaseToken: null,
} as const;

const queue: ReviewQueueTransportV1 = {
  allowedPackageTypes: ['mod', 'dlc'],
  items: [{
    submissionId: ids.submissionId,
    packageId,
    version: '1.0.0',
    packageType: 'mod',
    displayName: 'Snow',
    owner: { kind: 'community', publisherId },
    submittedAt: '2026-07-19T00:00:00.000Z',
    advisoryClaim: claim,
  }],
  nextCursor: {
    submittedAt: '2026-07-19T00:00:00.000Z',
    submissionId: ids.submissionId,
  },
};

const diff: ReviewDiffDataTransportV1 = {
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

const decision: ReviewDecisionTransportV1 = {
  reviewer: { role: 'moderator', label: '审核员' },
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
      Origin: publicSiteOrigin,
      'Sec-Fetch-Site': 'same-origin',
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
    getSubmissionSection: unexpected,
    getSubmissionReadme: unexpected,
    getSubmissionEntry: unexpected,
    getSubmissionStyle: unexpected,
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
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = jsonRequest(claimPath, {
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, mutationToken },
    });

    const response = await handlers.acquireClaim(bodyRequest, rejectedParams);

    expect(response.status).toBe(404);
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    expectPrivateResponse(response);
    await rejectedParams.catch(() => undefined);
  });

  it('checks mutation configuration before params, bodies, or lazy services', async () => {
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService,
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        PUBLIC_SITE_ORIGIN: 'not-an-origin',
      },
    });
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = jsonRequest(claimPath, {
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, mutationToken },
    });

    const response = await handlers.acquireClaim(bodyRequest, rejectedParams);

    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE' },
    });
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await rejectedParams.catch(() => undefined);
  });

  it.each([
    ['cross-origin Origin', { Origin: 'https://other.example' }],
    ['cross-site fetch metadata', { 'Sec-Fetch-Site': 'cross-site' }],
  ])('rejects %s before mutation params and body parsing', async (_label, headers) => {
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = jsonRequest(claimPath, {
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, mutationToken },
    }, 'POST', headers);

    const response = await handlers.acquireClaim(bodyRequest, rejectedParams);

    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'FORBIDDEN' } });
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await rejectedParams.catch(() => undefined);
  });

  it('lists a strict keyset page and passes an opaque cursor to the service', async () => {
    const listQueue = vi.fn<WorkshopReviewRouteService['listQueue']>(async () => queue);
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
    const body = await response.json();
    expect(body).toEqual({ schemaVersion: 1, data: queue });
    expect(JSON.stringify(body)).not.toContain('profileId');
    expectPrivateResponse(response);
    expect(response.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(JSON.stringify(body), 'utf8')));
  });

  it.each([
    '?unexpected=value',
    '?limit=0',
    '?cursor=not+base64url',
  ])('rejects an invalid queue query without resolving services: %s', async (query) => {
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });

    const response = await handlers.listQueue(request(`${queuePath}${query}`));

    expect(response.status).toBe(400);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('awaits and validates detail params before authenticating in the service', async () => {
    const getSubmission = vi.fn<WorkshopReviewRouteService['getSubmission']>(async (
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
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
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

  it('serves one typed submission section with a strict kind-specific query', async () => {
    const section: ReviewSubmissionSectionTransportV1 = {
      kind: 'relations',
      items: [{
        relation: 'dependency',
        targetId: 'daoyuan.core',
        range: '^5.0.0',
      }],
      total: 21,
      nextOffset: null,
    };
    const getSubmissionSection = vi.fn<
      WorkshopReviewRouteService['getSubmissionSection']
    >(async () => section);
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getSubmissionSection }),
      environment,
    });

    const response = await handlers.getSubmissionSection(
      request(`${submissionPath}/section?section=relations&offset=20`),
      submissionParameters(),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: section,
    });
    expect(getSubmissionSection).toHaveBeenCalledWith(
      expect.any(Request),
      { schemaVersion: 1, data: { submissionId: ids.submissionId } },
      { kind: 'relations', offset: 20 },
      environment,
    );
    expectPrivateResponse(response);
  });

  it.each([
    '?section=package&offset=1',
    '?section=entry&entryId=' + ids.entryId + '&path=assets%2Ftheme.css',
    '?section=style&path=assets%2Ftheme.css&offset=0',
    '?section=relations&entryId=' + ids.entryId,
    '?section=relations&offset=01',
  ])('rejects cross-kind section query fields without resolving services: %s', async (
    query,
  ) => {
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService,
      environment,
    });

    const response = await handlers.getSubmissionSection(
      request(`${submissionPath}/section${query}`),
      submissionParameters(),
    );

    expect(response.status).toBe(400);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('serves full reviewer sources only through exact no-store raw endpoints', async () => {
    const readme = `Intro\n\n${'界'.repeat(699_000)}`;
    const entry = {
      entryId: ids.entryId,
      type: 'worldbook' as const,
      content: { text: '<script>&'.repeat(400_000) },
    };
    const style = `/* ${'<>&'.repeat(170_000)} */`;
    const getSubmissionReadme = vi.fn<
      WorkshopReviewRouteService['getSubmissionReadme']
    >(async () => readme);
    const getSubmissionEntry = vi.fn<
      WorkshopReviewRouteService['getSubmissionEntry']
    >(async () => entry);
    const getSubmissionStyle = vi.fn<
      WorkshopReviewRouteService['getSubmissionStyle']
    >(async () => style);
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({
        getSubmissionReadme,
        getSubmissionEntry,
        getSubmissionStyle,
      }),
      environment,
    });

    const readmeResponse = await handlers.getSubmissionReadme(
      request(`${submissionPath}/readme`),
      submissionParameters(),
    );
    const readmeHead = await handlers.getSubmissionReadme(
      request(`${submissionPath}/readme`, { method: 'HEAD' }),
      submissionParameters(),
    );
    const entryResponse = await handlers.getSubmissionEntry(
      request(`${submissionPath}/entries/${ids.entryId}`),
      Promise.resolve({ submissionId: ids.submissionId, entryId: ids.entryId }),
    );
    const entryHead = await handlers.getSubmissionEntry(
      request(`${submissionPath}/entries/${ids.entryId}`, { method: 'HEAD' }),
      Promise.resolve({ submissionId: ids.submissionId, entryId: ids.entryId }),
    );
    const styleResponse = await handlers.getSubmissionStyle(
      request(`${submissionPath}/styles/assets/theme.css`),
      Promise.resolve({
        submissionId: ids.submissionId,
        stylePath: ['assets', 'theme.css'],
      }),
    );
    const styleHead = await handlers.getSubmissionStyle(
      request(`${submissionPath}/styles/assets/theme.css`, { method: 'HEAD' }),
      Promise.resolve({
        submissionId: ids.submissionId,
        stylePath: ['assets', 'theme.css'],
      }),
    );

    expect(await readmeResponse.text()).toBe(readme);
    expect(readmeResponse.headers.get('content-type')).toBe('text/markdown; charset=utf-8');
    expect(readmeResponse.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(readme, 'utf8')));
    expect(await readmeHead.text()).toBe('');
    expect(readmeHead.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(readme, 'utf8')));

    const expectedEntry = JSON.stringify({ schemaVersion: 1, data: entry });
    expect(Buffer.byteLength(expectedEntry, 'utf8'))
      .toBeGreaterThan(WORKSHOP_REVIEW_BROWSER_RESPONSE_MAX_BYTES);
    expect(entryResponse.status).toBe(200);
    expect(await entryResponse.text()).toBe(expectedEntry);
    expect(entryResponse.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(expectedEntry, 'utf8')));
    expect(entryResponse.headers.get('content-disposition'))
      .toBe(`inline; filename="${ids.entryId}.json"`);
    expect(await entryHead.text()).toBe('');
    expect(entryHead.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(expectedEntry, 'utf8')));
    expect(entryHead.headers.get('content-type'))
      .toBe('application/json; charset=utf-8');
    expect(entryHead.headers.get('content-disposition'))
      .toBe(`inline; filename="${ids.entryId}.json"`);

    expect(await styleResponse.text()).toBe(style);
    expect(styleResponse.headers.get('content-type')).toBe('text/plain; charset=utf-8');
    expect(styleResponse.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(style, 'utf8')));
    expect(await styleHead.text()).toBe('');
    expect(styleHead.headers.get('content-length'))
      .toBe(String(Buffer.byteLength(style, 'utf8')));
    expectPrivateResponse(readmeResponse);
    expectPrivateResponse(entryResponse);
    expectPrivateResponse(styleResponse);
  });

  it('streams a near-8 MiB multibyte entry and reauthorizes GET and HEAD', async () => {
    const frozenSubmissionMaxBytes = 8 * 1024 * 1024;
    const entry = {
      entryId: ids.entryId,
      type: 'character' as const,
      content: {
        text: '界'.repeat(Math.floor((frozenSubmissionMaxBytes - 8 * 1024) / 3)),
      },
    };
    const getSubmissionEntry = vi.fn<
      WorkshopReviewRouteService['getSubmissionEntry']
    >(async () => entry);
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ getSubmissionEntry }),
      environment,
    });
    const parameters = () => Promise.resolve({
      submissionId: ids.submissionId,
      entryId: ids.entryId,
    });

    const response = await handlers.getSubmissionEntry(
      request(`${submissionPath}/entries/${ids.entryId}`),
      parameters(),
    );
    const head = await handlers.getSubmissionEntry(
      request(`${submissionPath}/entries/${ids.entryId}`, { method: 'HEAD' }),
      parameters(),
    );

    const expected = Buffer.from(JSON.stringify({
      schemaVersion: 1,
      data: entry,
    }), 'utf8');
    expect(expected.byteLength).toBeGreaterThan(frozenSubmissionMaxBytes - 16 * 1024);
    expect(expected.byteLength).toBeLessThan(frozenSubmissionMaxBytes);
    expect(response.status).toBe(200);
    expect(response.headers.get('content-length')).toBe(String(expected.byteLength));
    expect(response.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(response.headers.get('content-security-policy'))
      .toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expectPrivateResponse(response);

    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const chunks: Uint8Array[] = [];
    for (;;) {
      const chunk = await reader!.read();
      if (chunk.done) break;
      chunks.push(chunk.value);
    }
    expect(chunks[0]?.byteLength).toBe(WORKSHOP_REVIEW_RAW_JSON_STREAM_CHUNK_BYTES);
    expect(Buffer.concat(chunks).equals(expected)).toBe(true);

    expect(head.status).toBe(200);
    expect(head.body).toBeNull();
    await expect(head.text()).resolves.toBe('');
    expect(head.headers.get('content-length')).toBe(String(expected.byteLength));
    expect(head.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(head.headers.get('content-security-policy'))
      .toBe("default-src 'none'; sandbox");
    expectPrivateResponse(head);
    expect(getSubmissionEntry).toHaveBeenCalledTimes(2);
    expect(getSubmissionEntry).toHaveBeenNthCalledWith(
      1,
      expect.any(Request),
      { schemaVersion: 1, data: { submissionId: ids.submissionId } },
      ids.entryId,
      environment,
    );
    expect(getSubmissionEntry).toHaveBeenNthCalledWith(
      2,
      expect.any(Request),
      { schemaVersion: 1, data: { submissionId: ids.submissionId } },
      ids.entryId,
      environment,
    );
  });

  it.each(['GET', 'HEAD'] as const)(
    'does not expose an entry when exact-submission authorization rejects %s',
    async (method) => {
      const getSubmissionEntry = vi.fn<
        WorkshopReviewRouteService['getSubmissionEntry']
      >(async () => {
        throw new WorkshopReviewError(
          'SUBMISSION_NOT_FOUND',
          'private submission content',
        );
      });
      const handlers = createWorkshopReviewHttpHandlers({
        getRequestService: () => serviceWith({ getSubmissionEntry }),
        environment,
      });

      const response = await handlers.getSubmissionEntry(
        request(`${submissionPath}/entries/${ids.entryId}`, { method }),
        Promise.resolve({
          submissionId: ids.submissionId,
          entryId: ids.entryId,
        }),
      );
      const text = await response.text();

      expect(response.status).toBe(404);
      expect(text).not.toContain('private submission content');
      expect(text).not.toContain(ids.entryId);
      if (method === 'HEAD') expect(text).toBe('');
      expectPrivateResponse(response);
      expect(getSubmissionEntry).toHaveBeenCalledWith(
        expect.any(Request),
        { schemaVersion: 1, data: { submissionId: ids.submissionId } },
        ids.entryId,
        environment,
      );
    },
  );

  it.each([true, false])('returns claim acquisition %s with create/replay status', async (changed) => {
    const acquireClaim = vi.fn<WorkshopReviewRouteService['acquireClaim']>(async () => ({
      value: { submissionId: ids.submissionId, advisoryClaim: claim },
      changed,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ acquireClaim }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { submissionId: ids.submissionId, mutationToken },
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
    const body = await response.json();
    expect(body).toEqual({
      schemaVersion: 1,
      data: { submissionId: ids.submissionId, advisoryClaim: claim },
    });
    expect(JSON.stringify(body)).not.toContain('profileId');
  });

  it('releases the exact advisory claim with a bounded versioned DELETE body', async () => {
    const releaseClaim = vi.fn<WorkshopReviewRouteService['releaseClaim']>(async () => ({
      value: { submissionId: ids.submissionId, advisoryClaim: unclaimed },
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

  it('rejects a forged release token and preserves a stale-token CAS conflict', async () => {
    const releaseClaim = vi.fn<WorkshopReviewRouteService['releaseClaim']>(async () => {
      throw new WorkshopReviewError(
        'REVIEW_CLAIM_CONFLICT',
        'private current claim generation',
      );
    });
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ releaseClaim }),
      environment,
    });
    const forged = await handlers.releaseClaim(
      jsonRequest(claimPath, {
        schemaVersion: 1,
        data: {
          submissionId: ids.submissionId,
          claimId: 'forged-claim',
          claimGeneration: 1,
        },
      }, 'DELETE'),
      submissionParameters(),
    );
    const stale = await handlers.releaseClaim(
      jsonRequest(claimPath, {
        schemaVersion: 1,
        data: {
          submissionId: ids.submissionId,
          claimId: ids.claimId,
          claimGeneration: 1,
        },
      }, 'DELETE'),
      submissionParameters(),
    );

    expect(forged.status).toBe(400);
    expect(stale.status).toBe(409);
    await expect(stale.text()).resolves.not.toContain('current claim generation');
    expect(releaseClaim).toHaveBeenCalledTimes(1);
  });

  it('rejects mutation queries, path/body mismatches, media types, encodings, and size', async () => {
    const getRequestService = vi.fn<() => WorkshopReviewRouteService>();
    const handlers = createWorkshopReviewHttpHandlers({ getRequestService, environment });
    const command = {
      schemaVersion: 1 as const,
      data: { submissionId: ids.otherSubmissionId, mutationToken },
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
      request(claimPath, {
        method: 'POST',
        headers: {
          Origin: publicSiteOrigin,
          'Sec-Fetch-Site': 'same-origin',
        },
        body: '{}',
      }),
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
    const decide = vi.fn<WorkshopReviewRouteService['decide']>(async () => ({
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
        mutationToken,
        note: null,
      },
    };

    const response = await handlers.decide(
      jsonRequest(decisionPath, command),
      submissionParameters(),
    );

    expect(response.status).toBe(changed ? 201 : 200);
    expect(decide).toHaveBeenCalledWith(expect.any(Request), command, environment);
    const body = await response.json();
    expect(body).toEqual({ schemaVersion: 1, data: decision });
    expect(JSON.stringify(body)).not.toContain('profileId');
  });

  it('normalizes additive decision fields within the selected rejection branch', async () => {
    const decide = vi.fn<WorkshopReviewRouteService['decide']>(async () => ({
      value: {
        reviewer: { role: 'moderator' as const, label: '审核员' as const },
        decidedAt: '2026-07-19T00:10:00.000Z',
        outcome: 'rejected' as const,
        reason: 'Needs revision.',
        feedbackCount: 0,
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
        mutationToken,
        reason: 'Needs revision.',
        feedback: [],
      },
    };
    const accepted = await handlers.decide(
      jsonRequest(decisionPath, rejection),
      submissionParameters(),
    );
    const additive = await handlers.decide(
      jsonRequest(decisionPath, {
        ...rejection,
        data: { ...rejection.data, note: null },
      }),
      submissionParameters(),
    );

    expect(accepted.status).toBe(201);
    expect(additive.status).toBe(201);
    expect(decide).toHaveBeenCalledTimes(2);
    expect(decide.mock.calls[1]?.[1]).toEqual(rejection);
  });

  it('serves the same strict diff projection to an authorized author or reviewer', async () => {
    const getDiff = vi.fn<WorkshopReviewRouteService['getDiff']>(async () => diff);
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
    expect(Number(response.headers.get('Content-Length')))
      .toBeLessThanOrEqual(WORKSHOP_REVIEW_BROWSER_RESPONSE_MAX_BYTES);
    expectPrivateResponse(response);
  });

  it('returns an owner-safe rejection projection including an empty-feedback reason', async () => {
    const safeRejection = projectAuthorSubmissionRejectionTransport(rejection);
    const getRejection = vi.fn<WorkshopReviewRouteService['getRejection']>(
      async () => safeRejection,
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
    const body = await response.json();
    expect(body).toEqual({
      schemaVersion: 1,
      data: safeRejection,
    });
    const serialized = JSON.stringify(body);
    expect(serialized).not.toContain('snapshotHash');
    expect(serialized).not.toContain('packageRecordId');
    expect(serialized).not.toContain('workItemId');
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
    const createRejectedRevision = vi.fn<
      WorkshopReviewRouteService['createRejectedRevision']
    >(async () => ({
      value: projectAuthorRejectedRevisionTransport(revision),
      changed,
    }));
    const handlers = createWorkshopReviewHttpHandlers({
      getRequestService: () => serviceWith({ createRejectedRevision }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: {
        submissionId: ids.submissionId,
        revisionCasToken: projectAuthorSubmissionRejectionTransport(rejection)
          .revisionCasToken,
      },
    };

    const response = await handlers.createRejectedRevision(
      jsonRequest(revisionPath, command),
      submissionParameters(),
    );

    expect(response.status).toBe(changed ? 201 : 200);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: { draftId: revision.draftId },
    });
  });

  it('streams a legal 8 MiB preview without materializing it in the HTTP handler', async () => {
    const chunk = new Uint8Array(64 * 1024);
    let remaining = WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES;
    let pullCount = 0;
    const stream = new ReadableStream<Uint8Array>({
      pull(controller) {
        pullCount += 1;
        if (remaining === 0) {
          controller.close();
          return;
        }
        const size = Math.min(chunk.byteLength, remaining);
        controller.enqueue(size === chunk.byteLength ? chunk : chunk.subarray(0, size));
        remaining -= size;
      },
    }, { highWaterMark: 0 });
    const getAssetPreview = vi.fn<WorkshopReviewRouteService['getAssetPreview']>(
      async () => ({
        stream,
        metadata: {
          size: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES,
          contentType: 'image/webp',
        },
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
    expect(response.headers.get('content-length'))
      .toBe(String(WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES));
    expect(response.headers.get('etag')).toBeNull();
    expect(response.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    expectPrivateResponse(response);
    expect(pullCount).toBe(0);
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const first = await reader?.read();
    expect(first?.value).toBe(chunk);
    expect(pullCount).toBe(1);
    await reader?.cancel();
  });

  it('fails closed and cancels a stream with invalid preview metadata', async () => {
    let canceled = false;
    const stream = new ReadableStream<Uint8Array>({
      cancel() {
        canceled = true;
      },
    }, { highWaterMark: 0 });
    const getAssetPreview = vi.fn<WorkshopReviewRouteService['getAssetPreview']>(
      async () => ({
        stream,
        metadata: {
          size: WORKSHOP_NORMALIZED_IMAGE_MAX_BYTES + 1,
          contentType: 'image/webp',
          privatePathname: 'private-pathname',
        },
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
    expect(canceled).toBe(true);
    expectPrivateResponse(response);
  });

  it.each([
    ['SUBMISSION_NOT_FOUND', 404],
    ['SUBMISSION_NOT_REVIEWABLE', 409],
    ['SUBMISSION_ALREADY_DECIDED', 409],
    ['SUBMISSION_SNAPSHOT_CONFLICT', 409],
    ['REVIEW_FORBIDDEN', 403],
    ['REVIEW_DEPENDENCY_INVALID', 422],
    ['REVIEW_FEEDBACK_LOCATOR_INVALID', 422],
    ['REVIEW_REVISION_CONFLICT', 409],
    ['REVIEW_CLAIM_CONFLICT', 409],
    ['REVIEW_DATA_INTEGRITY_FAILED', 503],
    ['REVIEW_INFRASTRUCTURE_FAILED', 503],
  ] as const)('maps %s to %s without leaking service details', async (code, status) => {
    const getDiff = vi.fn<WorkshopReviewRouteService['getDiff']>(async () => {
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
      summary: { ...diff.summary, assetChanges: -1 },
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
    const acquireClaim = vi.fn<WorkshopReviewRouteService['acquireClaim']>(async () => ({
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
        data: { submissionId: ids.submissionId, mutationToken },
      }),
      submissionParameters(),
    );

    expect(response.status).toBe(503);
  });
});
