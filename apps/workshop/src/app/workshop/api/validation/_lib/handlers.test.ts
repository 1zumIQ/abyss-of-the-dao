import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import {
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmittedVersionV1,
  type ValidationRunReadModelV1,
} from '@/modules/validation/domain';
import {
  projectWorkshopAuthorSubmitDraftOutcomeTransport,
  projectWorkshopAuthorValidationRunTransport,
} from '@/modules/validation/server';
import {
  WorkshopValidationAdmissionError,
} from '@/modules/validation/server/admission-error';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';

import {
  createWorkshopValidationHttpHandlers,
  type WorkshopValidationHttpRequestService,
} from './handlers';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const otherDraftId = '01890d57-02d8-7cc1-98a1-123456789abd';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789abf';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const publicSiteOrigin = 'https://daoyuan.example';
const draftValidationPath = `/workshop/api/drafts/${draftId}/validation-runs`;
const validationRunPath = `/workshop/api/validation-runs/${validationRunId}`;
const submissionPath = `/workshop/api/drafts/${draftId}/submissions`;
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: publicSiteOrigin,
});

const queuedRun: ValidationRunReadModelV1 = {
  validationRunId,
  snapshotId,
  draftId,
  revision: 7,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: '2026-07-18.v1',
  rulesetManifestHash: 'c'.repeat(64),
  staleReasons: [],
  isStale: false,
  status: 'queued',
  queuedAt: '2026-07-18T00:00:00.000Z',
  canSubmit: false,
};

const failedRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'failed',
  startedAt: '2026-07-18T00:00:01.000Z',
  failedAt: '2026-07-18T00:00:02.000Z',
  report: {
    validationRunId,
    snapshotId,
    draftId,
    revision: 7,
    sourceDraftHash: 'd'.repeat(64),
    snapshotHash: queuedRun.snapshotHash,
    catalogHash: queuedRun.catalogHash,
    rulesetVersion: queuedRun.rulesetVersion,
    rulesetManifestHash: queuedRun.rulesetManifestHash,
    status: 'failed',
    failure: {
      code: 'rule_execution_timed_out',
      message: 'A validation rule exceeded its execution deadline',
      retryable: true,
      failedRuleId: 'test.rule',
    },
  },
  canSubmit: false,
};

const blockedRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'completed',
  startedAt: '2026-07-18T00:00:01.000Z',
  completedAt: '2026-07-18T00:00:02.000Z',
  report: {
    validationRunId,
    snapshotId,
    draftId,
    revision: 7,
    sourceDraftHash: 'd'.repeat(64),
    snapshotHash: queuedRun.snapshotHash,
    catalogHash: queuedRun.catalogHash,
    rulesetVersion: queuedRun.rulesetVersion,
    rulesetManifestHash: queuedRun.rulesetManifestHash,
    status: 'completed',
    findings: [{
      source: 'validation',
      ruleId: 'test.rule',
      ruleVersion: '1',
      code: 'invalid',
      severity: 'error',
      message: 'The Draft contains an invalid value',
      locator: {
        area: 'package',
        target: { kind: 'package' },
      },
      relatedLocators: [],
    }],
    summary: {
      errorCount: 1,
      warningCount: 0,
      infoCount: 0,
      gate: 'blocked',
    },
  },
  canSubmit: false,
};

const passingRun: ValidationRunReadModelV1 = {
  ...queuedRun,
  status: 'completed',
  startedAt: '2026-07-18T00:00:01.000Z',
  completedAt: '2026-07-18T00:00:02.000Z',
  report: {
    validationRunId,
    snapshotId,
    draftId,
    revision: 7,
    sourceDraftHash: 'd'.repeat(64),
    snapshotHash: queuedRun.snapshotHash,
    catalogHash: queuedRun.catalogHash,
    rulesetVersion: queuedRun.rulesetVersion,
    rulesetManifestHash: queuedRun.rulesetManifestHash,
    status: 'completed',
    findings: [],
    summary: {
      errorCount: 0,
      warningCount: 0,
      infoCount: 0,
      gate: 'passed',
    },
  },
  canSubmit: true,
};

const createdSubmission: SubmittedVersionV1 = {
  submissionId,
  packageRecordId,
  packageId: `mod:pub_v1_${'d'.repeat(32)}.snow`,
  workItemId,
  draftId,
  revision: 7,
  validationRunId,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: '2026-07-18.v1',
  rulesetManifestHash: 'c'.repeat(64),
  reportHash: 'e'.repeat(64),
  contentHash: 'f'.repeat(64),
  version: '1.0.0',
  workItemStatus: 'awaiting_review',
  submittedAt: '2026-07-18T00:00:10.000Z',
  changed: true,
};

const createdOutcome: SubmitDraftOutcomeV1 = {
  outcome: 'submitted',
  submission: createdSubmission,
  report: passingRun.report,
};

function jsonRequest(
  pathname: string,
  body: unknown,
  headers: HeadersInit = {},
): Request {
  return new Request(`${publicSiteOrigin}${pathname}`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: publicSiteOrigin,
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

function draftParameters(
  overrides: Partial<Readonly<{ draftId: string }>> = {},
): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve({ draftId, ...overrides });
}

function runParameters(
  overrides: Partial<Readonly<{ runId: string }>> = {},
): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve({ runId: validationRunId, ...overrides });
}

function serviceWith(
  overrides: Partial<WorkshopValidationHttpRequestService> = {},
): WorkshopValidationHttpRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop validation request operation');
  };
  return {
    validateDraft: unused,
    getValidationRun: unused,
    submitDraft: unused,
    ...overrides,
  };
}

const mutationHandlerCases = [
  ['Draft validation', 'validateDraft', draftValidationPath],
  ['Draft submission', 'submitDraft', submissionPath],
] as const;

describe('Workshop validation HTTP handlers', () => {
  it('checks the exact zone enable flag before the mutation boundary or request input', async () => {
    const getRequestService = vi.fn<() => WorkshopValidationHttpRequestService>();
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const request = new Request(`${publicSiteOrigin}${draftValidationPath}`, {
      method: 'POST',
    });

    const response = await handlers.validateDraft(request, rejectedParams);

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'NOT_FOUND',
        message: 'The requested Workshop validation endpoint does not exist',
      },
    });
    await rejectedParams.catch(() => undefined);
  });

  it.each(mutationHandlerCases)(
    'maps invalid PUBLIC_SITE_ORIGIN to 503 before %s input or service resolution',
    async (_name, operation, pathname) => {
      const getRequestService = vi.fn<() => WorkshopValidationHttpRequestService>();
      const handlers = createWorkshopValidationHttpHandlers({
        getRequestService,
        environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      });
      const rejectedParams = Promise.reject(new Error('must not be observed'));
      const request = jsonRequest(
        `${pathname}?unexpected=1`,
        { malformed: 'must not be read' },
      );

      const response = await handlers[operation](request, rejectedParams);

      expect(response.status).toBe(503);
      expect(request.bodyUsed).toBe(false);
      expect(getRequestService).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toEqual({
        schemaVersion: 1,
        data: {
          code: 'SERVICE_UNAVAILABLE',
          message: 'The Workshop validation service is temporarily unavailable',
        },
      });
      await rejectedParams.catch(() => undefined);
    },
  );

  it.each([
    ['a foreign Origin', { Origin: 'https://foreign.example' }],
    [
      'cross-site fetch metadata',
      { Origin: publicSiteOrigin, 'Sec-Fetch-Site': 'cross-site' },
    ],
  ] as const)(
    'maps %s to 403 before mutation params, query, body, or services',
    async (_name, headers) => {
      const getRequestService = vi.fn<() => WorkshopValidationHttpRequestService>();
      const handlers = createWorkshopValidationHttpHandlers({
        getRequestService,
        environment,
      });

      for (const [, operation, pathname] of mutationHandlerCases) {
        const rejectedParams = Promise.reject(new Error('must not be observed'));
        const request = jsonRequest(
          `${pathname}?unexpected=1`,
          { malformed: 'must not be read' },
          headers,
        );

        const response = await handlers[operation](request, rejectedParams);

        expect(response.status).toBe(403);
        expect(request.bodyUsed).toBe(false);
        await expect(response.json()).resolves.toMatchObject({
          schemaVersion: 1,
          data: { code: 'FORBIDDEN' },
        });
        await rejectedParams.catch(() => undefined);
      }
      expect(getRequestService).not.toHaveBeenCalled();
    },
  );

  it('validates a versioned Draft command and binds it to the URL', async () => {
    const validateDraft = vi.fn<WorkshopValidationHttpRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, expectedRevision: 7 },
    };
    const request = jsonRequest(draftValidationPath, command);

    const response = await handlers.validateDraft(request, draftParameters());

    expect(response.status).toBe(202);
    expect(response.headers.get('location')).toBe(validationRunPath);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorValidationRunTransport(queuedRun),
    });
    expect(validateDraft).toHaveBeenCalledWith(request, command, environment);

    const mismatched = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        ...command,
        data: { ...command.data, draftId: otherDraftId },
      }),
      draftParameters(),
    );
    expect(mismatched.status).toBe(400);
    expect(validateDraft).toHaveBeenCalledTimes(1);
  });

  it('does not require browser mutation metadata for a validation run read', async () => {
    const getValidationRun = vi.fn<
      WorkshopValidationHttpRequestService['getValidationRun']
    >(async () => queuedRun);
    const readEnvironment = Object.freeze({
      DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
    });
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ getValidationRun }),
      environment: readEnvironment,
    });
    const request = new Request(`${publicSiteOrigin}${validationRunPath}`);

    const response = await handlers.getValidationRun(request, runParameters());

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorValidationRunTransport(queuedRun),
    });
    expect(getValidationRun).toHaveBeenCalledWith(
      request,
      {
        schemaVersion: 1,
        data: { validationRunId },
      },
      readEnvironment,
    );
  });

  it.each([
    ['failed infrastructure', failedRun],
    ['blocked content', blockedRun],
  ] as const)('returns a persisted %s run as a successful run fact', async (_name, run) => {
    const validateDraft = vi.fn<WorkshopValidationHttpRequestService['validateDraft']>(
      async () => run,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });

    const response = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      }),
      draftParameters(),
    );

    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toMatchObject({
      schemaVersion: 1,
      data: {
        status: run.status,
        canSubmit: false,
      },
    });
    expect(body.data).not.toHaveProperty('findings');
  });

  it('creates a submission with 201 and returns an idempotent replay with 200', async () => {
    const submitDraft = vi.fn<WorkshopValidationHttpRequestService['submitDraft']>(
      async () => createdOutcome,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, expectedRevision: 7 },
    };

    const created = await handlers.submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );
    expect(created.status).toBe(201);
    await expect(created.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorSubmitDraftOutcomeTransport(createdOutcome),
    });

    submitDraft.mockResolvedValueOnce({
      ...createdOutcome,
      submission: { ...createdSubmission, changed: false },
    });
    const replay = await handlers.submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      data: {
        outcome: 'submitted',
        submission: { submissionId, changed: false },
      },
    });

    const mismatched = await handlers.submitDraft(
      jsonRequest(submissionPath, {
        ...command,
        data: { ...command.data, draftId: otherDraftId },
      }),
      draftParameters(),
    );
    expect(mismatched.status).toBe(400);
    expect(submitDraft).toHaveBeenCalledTimes(2);
  });

  it.each([
    [
      'blocked validation',
      { outcome: 'validation_blocked', report: blockedRun.report },
      422,
    ],
    [
      'persisted infrastructure failure',
      { outcome: 'validation_failed', report: failedRun.report },
      503,
    ],
  ] as const)('returns the summary-only %s outcome with %s', async (_name, outcome, status) => {
    const submitDraft = vi.fn<WorkshopValidationHttpRequestService['submitDraft']>(
      async () => outcome,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft }),
      environment,
    });

    const response = await handlers.submitDraft(
      jsonRequest(submissionPath, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      }),
      draftParameters(),
    );

    expect(response.status).toBe(status);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    const body = await response.json();
    expect(body).toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorSubmitDraftOutcomeTransport(outcome),
    });
    expect(body.data.validation).not.toHaveProperty('findings');
  });

  it('returns 202 and the canonical run Location while validation is pending', async () => {
    const outcome: SubmitDraftOutcomeV1 = {
      outcome: 'validation_pending',
      run: queuedRun,
    };
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft: async () => outcome }),
      environment,
    });

    const response = await handlers.submitDraft(
      jsonRequest(submissionPath, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      }),
      draftParameters(),
    );

    expect(response.status).toBe(202);
    expect(response.headers.get('location')).toBe(validationRunPath);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorSubmitDraftOutcomeTransport(outcome),
    });
  });

  it('never exposes validation snapshot or integrity identities to authors', async () => {
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({
        validateDraft: async () => passingRun,
        submitDraft: async () => createdOutcome,
      }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, expectedRevision: 7 },
    };

    const runResponse = await handlers.validateDraft(
      jsonRequest(draftValidationPath, command),
      draftParameters(),
    );
    const submissionResponse = await handlers.submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );
    const serialized = `${await runResponse.text()}${await submissionResponse.text()}`;

    for (const privateField of [
      'snapshotId',
      'snapshotHash',
      'snapshotSha256',
      'frozenSnapshot',
      'sourceDraftHash',
      'catalogHash',
      'trustedCatalog',
      'rulesetManifestHash',
      'reportHash',
      'contentHash',
      'findings',
      'payload',
      'canonical',
    ]) {
      expect(serialized).not.toContain(`\"${privateField}\"`);
    }
  });

  it('rejects params before query, query before body, and malformed path/body input', async () => {
    const validateDraft = vi.fn<WorkshopValidationHttpRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const getValidationRun = vi.fn<
      WorkshopValidationHttpRequestService['getValidationRun']
    >(async () => queuedRun);
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft, getValidationRun }),
      environment,
    });

    const invalidParams = await handlers.validateDraft(
      new Request(`${publicSiteOrigin}${draftValidationPath}?unexpected=1`, {
        method: 'POST',
        headers: { Origin: publicSiteOrigin },
      }),
      Promise.resolve({ draftId: 'not-a-v7', extra: 'value' }),
    );
    expect(invalidParams.status).toBe(404);

    const withQuery = await handlers.validateDraft(
      new Request(`${publicSiteOrigin}${draftValidationPath}?unexpected=`, {
        method: 'POST',
        headers: { Origin: publicSiteOrigin },
      }),
      draftParameters(),
    );
    expect(withQuery.status).toBe(400);

    const rejectedParams = await handlers.getValidationRun(
      new Request(`https://daoyuan.example${validationRunPath}`),
      Promise.reject(new Error('private route failure')),
    );
    expect(rejectedParams.status).toBe(404);
    await expect(rejectedParams.text()).resolves.not.toContain('private route failure');

    const extraRunParam = await handlers.getValidationRun(
      new Request(`https://daoyuan.example${validationRunPath}`),
      Promise.resolve({ runId: validationRunId, unexpected: 'value' }),
    );
    expect(extraRunParam.status).toBe(404);

    const runWithQuery = await handlers.getValidationRun(
      new Request(`https://daoyuan.example${validationRunPath}?unexpected=1`),
      runParameters(),
    );
    expect(runWithQuery.status).toBe(400);
    expect(validateDraft).not.toHaveBeenCalled();
    expect(getValidationRun).not.toHaveBeenCalled();
  });

  it('strips additive fields while rejecting future schemas and invalid transport', async () => {
    const validateDraft = vi.fn<WorkshopValidationHttpRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: { draftId, expectedRevision: 7 },
    };

    const additiveField = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        ...command,
        unexpected: true,
        data: { ...command.data, clientClaimedHash: 'untrusted' },
      }),
      draftParameters(),
    );
    const futureSchema = await handlers.validateDraft(
      jsonRequest(draftValidationPath, { ...command, schemaVersion: 2 }),
      draftParameters(),
    );
    const wrongMediaType = await handlers.validateDraft(
      jsonRequest(draftValidationPath, command, { 'Content-Type': 'text/plain' }),
      draftParameters(),
    );
    const compressed = await handlers.validateDraft(
      jsonRequest(draftValidationPath, command, { 'Content-Encoding': 'gzip' }),
      draftParameters(),
    );
    const oversized = await handlers.validateDraft(
      jsonRequest(draftValidationPath, command, {
        'Content-Length': String(WORKSHOP_API_JSON_MAX_BYTES + 1),
      }),
      draftParameters(),
    );
    const actualOversized = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        ...command,
        padding: 'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES),
      }),
      draftParameters(),
    );
    const invalidUtf8 = await handlers.validateDraft(
      new Request(`${publicSiteOrigin}${draftValidationPath}`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          Origin: publicSiteOrigin,
        },
        body: new Uint8Array([0x7b, 0xc3, 0x28, 0x7d]),
      }),
      draftParameters(),
    );

    expect(additiveField.status).toBe(202);
    expect(futureSchema.status).toBe(400);
    expect(wrongMediaType.status).toBe(415);
    expect(compressed.status).toBe(415);
    expect(oversized.status).toBe(413);
    expect(actualOversized.status).toBe(413);
    expect(invalidUtf8.status).toBe(400);
    expect(validateDraft).toHaveBeenCalledTimes(1);
    expect(validateDraft).toHaveBeenCalledWith(
      expect.any(Request),
      command,
      environment,
    );
  });

  it.each([
    ['DRAFT_NOT_FOUND', 404],
    ['DRAFT_NOT_EDITABLE', 409],
    ['DRAFT_REVISION_CONFLICT', 409],
    ['SOURCE_BINDING_INVALID', 422],
    ['INHERITED_SOURCE_UNAVAILABLE', 409],
    ['CATALOG_SNAPSHOT_FAILED', 503],
    ['VALIDATION_INFRASTRUCTURE_FAILED', 503],
    ['VALIDATION_BLOCKED', 422],
    ['VALIDATION_RUN_STALE', 409],
    ['VALIDATION_RUN_NOT_FOUND', 404],
    ['SUBMISSION_CONFLICT', 409],
  ] as const)('maps %s to %s without leaking service details', async (code, status) => {
    const validateDraft = vi.fn<WorkshopValidationHttpRequestService['validateDraft']>(
      async () => {
        throw new WorkshopValidationError(
          code,
          'secret SQL, private pathname, and stack',
        );
      },
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });

    const response = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      }),
      draftParameters(),
    );
    const text = await response.text();

    expect(response.status).toBe(status);
    expect(text).toContain(code);
    expect(text).not.toContain('secret');
    expect(text).not.toContain('pathname');
  });

  it('returns a bounded 429 admission response with retry guidance', async () => {
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({
        validateDraft: async () => {
          throw new WorkshopValidationAdmissionError(59.2);
        },
      }),
      environment,
    });

    const response = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      }),
      draftParameters(),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE' },
    });
  });

  it('maps identity, unknown, and malformed service results to safe envelopes', async () => {
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, expectedRevision: 7 },
    };
    const handlerFor = (
      validateDraft: WorkshopValidationHttpRequestService['validateDraft'],
    ) => createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });

    const unauthenticated = await handlerFor(async () => {
      throw new WorkshopIdentityError(
        'AUTHENTICATION_REQUIRED',
        'private cookie contents',
      );
    }).validateDraft(
      jsonRequest(draftValidationPath, command),
      draftParameters(),
    );
    expect(unauthenticated.status).toBe(401);
    await expect(unauthenticated.text()).resolves.not.toContain('cookie contents');

    const forbidden = await handlerFor(async () => {
      throw new WorkshopIdentityError('PROFILE_BANNED', 'private moderation reason');
    }).validateDraft(
      jsonRequest(draftValidationPath, command),
      draftParameters(),
    );
    expect(forbidden.status).toBe(403);
    await expect(forbidden.text()).resolves.not.toContain('moderation reason');

    const unknown = await handlerFor(async () => {
      throw new Error('private internal exception');
    }).validateDraft(
      jsonRequest(draftValidationPath, command),
      draftParameters(),
    );
    expect(unknown.status).toBe(503);
    await expect(unknown.text()).resolves.not.toContain('internal exception');

    const malformed = await handlerFor(
      async () => ({ ...queuedRun, revision: -1 }),
    ).validateDraft(
      jsonRequest(draftValidationPath, command),
      draftParameters(),
    );
    expect(malformed.status).toBe(503);
  });

  it('maps malformed and unknown submit outcomes to a safe 503 envelope', async () => {
    const command = {
      schemaVersion: 1 as const,
      data: { draftId, expectedRevision: 7 },
    };
    const handlerFor = (
      submitDraft: WorkshopValidationHttpRequestService['submitDraft'],
    ) => createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft }),
      environment,
    });

    const malformed = await handlerFor(async () => ({
      outcome: 'validation_blocked',
      report: { internalReason: 'private SQL state' },
    } as never)).submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );
    const unknown = await handlerFor(async () => {
      throw new Error('private submit exception');
    }).submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );

    expect(malformed.status).toBe(503);
    await expect(malformed.text()).resolves.not.toContain('SQL state');
    expect(unknown.status).toBe(503);
    await expect(unknown.text()).resolves.not.toContain('submit exception');
  });
});
