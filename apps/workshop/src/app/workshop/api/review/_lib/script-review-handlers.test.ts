import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopReviewError } from '@daoyuan/review/domain';
import type { ScriptReviewAnalysisView } from '@daoyuan/script-review/domain/analysis-view';
import { ScriptReviewRequestError } from '@daoyuan/script-review/server/retry';
import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';

const mocks = vi.hoisted(() => ({
  hasWorkshopSession: vi.fn(),
  hasWorkshopPrimarySession: vi.fn(),
  withReadOnlyActor: vi.fn(),
  withMutationActor: vi.fn(),
  authorizeSubmissionAccess: vi.fn(),
  readFacts: vi.fn(),
  present: vi.fn(),
  retry: vi.fn(),
  available: vi.fn(),
}));

vi.mock('#workshop/provider/production-access', () => ({
  evaluateWorkshopScriptReviewAvailability: mocks.available,
}));

vi.mock('@daoyuan/workshop-governance/identity/server/read-only-identity', async (importOriginal) => ({
  ...await importOriginal<typeof import('@daoyuan/workshop-governance/identity/server/read-only-identity')>(),
  hasWorkshopSession: mocks.hasWorkshopSession,
  hasWorkshopPrimarySession: mocks.hasWorkshopPrimarySession,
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

vi.mock('@/platform/review/read-runtime', () => ({
  workshopReviewReadOperations: {
    authorizeSubmissionAccess: mocks.authorizeSubmissionAccess,
  },
}));

vi.mock('@/platform/script-review/analysis-read', () => ({
  readWorkshopScriptReviewAnalysisFacts: mocks.readFacts,
  presentWorkshopScriptReviewAnalysis: mocks.present,
}));

vi.mock('@/platform/script-review/retry', () => ({
  retryWorkshopScriptReview: mocks.retry,
}));

import {
  workshopScriptReviewAnalysisHttpHandler,
  workshopScriptReviewRetryHttpHandler,
} from './script-review-handlers';

const ids = {
  submissionId: '01890d57-02d8-7cc1-98a1-123456789a01',
  attemptId: '01890d57-02d8-7cc1-98a1-123456789a02',
  clientRequestId: '01890d57-02d8-7cc1-98a1-123456789a03',
};
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789a05',
  publisherId: `pub_v1_${'b'.repeat(32)}`,
  status: 'active',
  roles: ['admin'],
};
const environment = {
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: 'https://daoyuan.example',
};
const transaction = { active: false };
const analysisPath = `/workshop/api/review/submissions/${ids.submissionId}/script-review`;
const retryPath = `${analysisPath}/attempts`;
const view: ScriptReviewAnalysisView = {
  state: 'available',
  viewToken: `script_review_view_v1_${'a'.repeat(43)}`,
  attempt: null,
  report: { kind: 'none' },
  scriptNames: {},
  decisionRecord: null,
  retry: null,
};
const retryCommand = {
  clientRequestId: ids.clientRequestId,
  afterAttemptId: ids.attemptId,
  bypassedStages: ['deobfuscation'],
} as const;

function request(pathname: string, init: RequestInit = {}): Request {
  return new Request(`https://daoyuan.example${pathname}`, init);
}

function retryRequest(data: unknown, init: RequestInit = {}, pathname = retryPath): Request {
  return request(pathname, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://daoyuan.example',
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify({ schemaVersion: 1, data }),
    ...init,
  });
}

function submissionParameters() {
  return Promise.resolve({ submissionId: ids.submissionId });
}

function expectPrivateResponse(response: Response): void {
  expect(response.headers.get('cache-control')).toBe('private, no-store');
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries(environment)) vi.stubEnv(key, value);
  mocks.available.mockResolvedValue(true);
  mocks.hasWorkshopSession.mockResolvedValue(false);
  mocks.hasWorkshopPrimarySession.mockResolvedValue(true);
  mocks.withReadOnlyActor.mockImplementation(async (
    _request: Request,
    operation: (viewer: WorkshopActor, value: typeof transaction) => Promise<unknown>,
  ) => {
    transaction.active = true;
    try {
      return { actor, created: false, lookupKeyRotated: false, result: await operation(actor, transaction) };
    } finally {
      transaction.active = false;
    }
  });
  mocks.authorizeSubmissionAccess.mockResolvedValue({
    submissionId: ids.submissionId,
    snapshotHash: 'a'.repeat(64),
  });
});

afterEach(() => {
  transaction.active = false;
  vi.unstubAllEnvs();
});

describe('Script Review analysis view', () => {
  it('reads the facts after Review authorizes the submission and the report after the transaction', async () => {
    const facts = { kind: 'available' };
    mocks.readFacts.mockImplementationOnce(async () => {
      expect(transaction.active).toBe(true);
      return facts;
    });
    mocks.present.mockImplementationOnce(async () => {
      expect(transaction.active).toBe(false);
      return view;
    });

    const response = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());

    expect(response.status).toBe(200);
    expectPrivateResponse(response);
    expect(await response.json()).toEqual({ schemaVersion: 1, data: view });
    expect(mocks.authorizeSubmissionAccess).toHaveBeenCalledWith(actor, transaction, ids.submissionId);
    expect(mocks.readFacts).toHaveBeenCalledWith(actor, transaction, {
      submissionId: ids.submissionId,
      snapshotHash: 'a'.repeat(64),
    });
    expect(mocks.present).toHaveBeenCalledWith(facts);
  });

  it('conceals a submission Review does not show before reading any analysis', async () => {
    mocks.authorizeSubmissionAccess.mockRejectedValueOnce(new WorkshopReviewError('SUBMISSION_NOT_FOUND', 'Hidden submission'));

    const response = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());

    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({ data: { code: 'SUBMISSION_NOT_FOUND' } });
    expect(mocks.readFacts).not.toHaveBeenCalled();
    expect(mocks.present).not.toHaveBeenCalled();
  });

  it('requires a session and rejects disabled zones, extra queries and unknown submissions', async () => {
    mocks.withReadOnlyActor.mockResolvedValueOnce(null);
    const unauthenticated = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());
    expect(unauthenticated.status).toBe(401);

    const query = await workshopScriptReviewAnalysisHttpHandler(request(`${analysisPath}?x=1`), submissionParameters());
    expect(query.status).toBe(400);

    const invalidId = await workshopScriptReviewAnalysisHttpHandler(
      request(analysisPath),
      Promise.resolve({ submissionId: 'not-a-uuid' }),
    );
    expect(invalidId.status).toBe(404);

    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'false');
    const disabled = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());
    expect(disabled.status).toBe(404);
    expect(mocks.withReadOnlyActor).toHaveBeenCalledTimes(1);
  });

  it('answers unavailable when the view cannot be assembled', async () => {
    mocks.readFacts.mockResolvedValueOnce({ kind: 'available' });
    mocks.present.mockRejectedValueOnce(new Error('private provider detail'));

    const response = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());

    expect(response.status).toBe(503);
    expect(await response.text()).not.toContain('private provider detail');
  });
});

describe('Unavailable Script Review', () => {
  it('hides the analysis view and refuses retries without reading or admitting anything', async () => {
    mocks.available.mockResolvedValue(false);

    const analysis = await workshopScriptReviewAnalysisHttpHandler(request(analysisPath), submissionParameters());
    const retry = await workshopScriptReviewRetryHttpHandler(retryRequest(retryCommand), submissionParameters());

    expect(analysis.status).toBe(404);
    expect(retry.status).toBe(404);
    expect(mocks.withReadOnlyActor).not.toHaveBeenCalled();
    expect(mocks.readFacts).not.toHaveBeenCalled();
    expect(mocks.withMutationActor).not.toHaveBeenCalled();
    expect(mocks.retry).not.toHaveBeenCalled();
  });
});

describe('Script Review retry', () => {
  it('admits a retry and answers replays without a new attempt', async () => {
    const result = { attemptId: ids.clientRequestId, changed: true, bypassedStages: ['deobfuscation'] };
    mocks.retry.mockResolvedValueOnce(result);
    const retry = retryRequest(retryCommand);

    const created = await workshopScriptReviewRetryHttpHandler(retry, submissionParameters());

    expect(created.status).toBe(201);
    expectPrivateResponse(created);
    expect(await created.json()).toEqual({ schemaVersion: 1, data: result });
    expect(mocks.retry).toHaveBeenCalledWith(
      expect.objectContaining({ withMutationActor: mocks.withMutationActor }),
      retry,
      { submissionId: ids.submissionId, ...retryCommand },
      expect.anything(),
    );

    mocks.retry.mockResolvedValueOnce({ ...result, changed: false });
    const replay = await workshopScriptReviewRetryHttpHandler(retryRequest(retryCommand), submissionParameters());
    expect(replay.status).toBe(200);
  });

  it.each([
    [new ScriptReviewRequestError('SCRIPT_REVIEW_RETRY_CONFLICT'), 409, 'SCRIPT_REVIEW_RETRY_CONFLICT', false],
    [new ScriptReviewRequestError('SCRIPT_REVIEW_NOT_FOUND'), 404, 'SCRIPT_REVIEW_NOT_FOUND', false],
    [new ScriptReviewRequestError('SCRIPT_REVIEW_DATA_INTEGRITY_FAILED'), 503, 'SCRIPT_REVIEW_DATA_INTEGRITY_FAILED', false],
    [new WorkshopIdentityError('FORBIDDEN', 'Administrator required'), 403, 'FORBIDDEN', false],
    [new WorkshopMutationOutcomeUnknownError(new Error('dispatch lost')), 503, 'SERVICE_UNAVAILABLE', true],
  ])('maps %o to its HTTP error', async (error, status, code, outcomeUnknown) => {
    mocks.retry.mockRejectedValueOnce(error);

    const response = await workshopScriptReviewRetryHttpHandler(retryRequest(retryCommand), submissionParameters());

    expect(response.status).toBe(status);
    expect(await response.json()).toMatchObject({ data: { code, outcomeUnknown } });
  });

  it('requires a primary session before reading the retry', async () => {
    mocks.hasWorkshopPrimarySession.mockResolvedValueOnce(false);

    const response = await workshopScriptReviewRetryHttpHandler(retryRequest(retryCommand), submissionParameters());

    expect(response.status).toBe(401);
    expect(await response.json()).toMatchObject({ data: { code: 'AUTHENTICATION_REQUIRED' } });
    expect(mocks.retry).not.toHaveBeenCalled();
  });

  it('rejects cross-site, malformed and non-canonical requests before retrying', async () => {
    const crossSite = await workshopScriptReviewRetryHttpHandler(
      retryRequest(retryCommand, {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: 'https://attacker.example',
          'Sec-Fetch-Site': 'cross-site',
        },
      }),
      submissionParameters(),
    );
    expect(crossSite.status).toBe(403);

    const query = await workshopScriptReviewRetryHttpHandler(
      retryRequest(retryCommand, {}, `${retryPath}?x=1`),
      submissionParameters(),
    );
    expect(query.status).toBe(400);

    const unordered = await workshopScriptReviewRetryHttpHandler(
      retryRequest({ ...retryCommand, bypassedStages: ['derived_scan', 'original_scan'] }),
      submissionParameters(),
    );
    expect(unordered.status).toBe(400);

    const missing = await workshopScriptReviewRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequestId }),
      submissionParameters(),
    );
    expect(missing.status).toBe(400);
    expect(mocks.retry).not.toHaveBeenCalled();
  });
});
