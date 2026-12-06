import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';
import {
  WorkshopValidationError,
  type SubmitDraftOutcomeV1,
  type SubmittedVersionV1,
  type ValidationRunReadModelV1,
} from '@daoyuan/validation/domain';
import {
  projectWorkshopAuthorSubmitDraftOutcomeTransport,
  projectWorkshopAuthorValidationRunTransport,
} from '@daoyuan/validation/server/author-transport';
import {
  WorkshopValidationAdmissionError,
} from '@daoyuan/validation/server/admission-error';
import { WORKSHOP_API_JSON_MAX_BYTES } from '@/app/workshop/api/_lib/http';
import {
  collectFailureReports,
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment as environment,
  expectErrorEnvelope,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest,
} from '@/app/workshop/api/_lib/__tests__/handler-http';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';

import type {
  WorkshopValidationRequestService,
} from '@daoyuan/validation/server/request-service';

import { createWorkshopValidationHttpHandlers } from './handlers';

const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const validationRunId = '01890d57-02d8-7cc1-98a1-123456789abe';
const snapshotId = '01890d57-02d8-7cc1-98a1-123456789abf';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789ac0';
const workItemId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const submissionId = '01890d57-02d8-7cc1-98a1-123456789ac2';
const draftValidationPath = `/workshop/api/drafts/${draftId}/validation-runs`;
const validationRunPath = `/workshop/api/validation-runs/${validationRunId}`;
const submissionPath = `/workshop/api/drafts/${draftId}/submissions`;

const queuedRun: ValidationRunReadModelV1 = {
  validationRunId,
  snapshotId,
  draftId,
  revision: 7,
  snapshotHash: 'a'.repeat(64),
  catalogHash: 'b'.repeat(64),
  rulesetVersion: '2026-07-18.v1',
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

const command = Object.freeze({
  schemaVersion: 1 as const,
  data: Object.freeze({ expectedRevision: 7 }),
});

function draftParameters(): Promise<Readonly<Record<string, string>>> {
  return Promise.resolve({ draftId });
}

function serviceWith(
  overrides: Partial<WorkshopValidationRequestService> = {},
): WorkshopValidationRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop validation request operation');
  };
  return {
    validateDraft: unused,
    submitDraft: unused,
    ...overrides,
  };
}

function handlersWith(overrides: Partial<WorkshopValidationRequestService>) {
  return createWorkshopValidationHttpHandlers({
    getRequestService: () => serviceWith(overrides),
    environment,
  });
}

const mutationHandlerCases = [
  ['Draft validation', 'validateDraft', draftValidationPath, 'validate_draft'],
  ['Draft submission', 'submitDraft', submissionPath, 'submit_draft'],
] as const;

describe.each(mutationHandlerCases)('%s mutation guards', (_name, operation, pathname, reportedOperation) => {
  it('checks the exact zone enable flag before the mutation boundary or request input', async () => {
    const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService,
      environment: inexactZoneFlagEnvironment,
    });
    const params = unobservedParams();
    const request = jsonMutationRequest(pathname, command);

    const response = await handlers[operation](request, params);

    await expectRefusedBeforeInput(response, { request, params }, 404, 'NOT_FOUND');
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('maps invalid PUBLIC_SITE_ORIGIN to 503 before input or service resolution', async () => {
    const reports = collectFailureReports();
    const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
    });
    const params = unobservedParams();
    const request = jsonMutationRequest(
      `${pathname}?unexpected=1`,
      { malformed: 'must not be read' },
    );

    const response = await handlers[operation](request, params);

    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: reportedOperation,
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'mutation_boundary' },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    await expectRefusedBeforeInput(response, { request, params }, 503, 'SERVICE_UNAVAILABLE');
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it.each(crossSiteMutationHeaders)(
    'maps %s to 403 before mutation params, query, body, or services',
    async (_label, headers) => {
      const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
      const handlers = createWorkshopValidationHttpHandlers({ getRequestService, environment });
      const params = unobservedParams();
      const request = jsonMutationRequest(
        `${pathname}?unexpected=1`,
        { malformed: 'must not be read' },
        { headers },
      );

      const response = await handlers[operation](request, params);

      await expectRefusedBeforeInput(response, { request, params }, 403, 'FORBIDDEN');
      expect(getRequestService).not.toHaveBeenCalled();
    },
  );

  it('reports initialization failures with their precise phase', async () => {
    const reports = collectFailureReports();
    const handlers = createWorkshopValidationHttpHandlers({
      environment,
      getRequestService: () => { throw new TypeError('private runtime configuration'); },
    });

    const response = await handlers[operation](
      jsonMutationRequest(pathname, command),
      draftParameters(),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
    expect(reports).toHaveLength(1);
    expect(reports[0]).toMatchObject({
      operation: reportedOperation,
      error: { phase: 'runtime_initialization', durationMs: expect.any(Number) },
    });
    expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
    expect(JSON.stringify(reports)).not.toContain('private runtime configuration');
  });
});

describe('Workshop validation HTTP handlers', () => {
  it('assembles a versioned Draft command from the body and URL', async () => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = handlersWith({ validateDraft });
    const request = jsonMutationRequest(draftValidationPath, command);

    const response = await handlers.validateDraft(request, draftParameters());

    expect(response.status).toBe(202);
    expect(response.headers.get('location')).toBe(validationRunPath);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorValidationRunTransport(queuedRun),
    });
    expect(validateDraft).toHaveBeenCalledWith(
      request,
      {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      },
      environment,
    );
  });

  it.each([
    ['failed infrastructure', failedRun],
    ['blocked content', blockedRun],
  ] as const)('returns a persisted %s run as a successful run fact', async (_name, run) => {
    const handlers = handlersWith({ validateDraft: async () => run });

    const response = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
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
    const submitDraft = vi.fn<WorkshopValidationRequestService['submitDraft']>(
      async () => createdOutcome,
    );
    const handlers = handlersWith({ submitDraft });

    const created = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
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
      jsonMutationRequest(submissionPath, command),
      draftParameters(),
    );
    expect(replay.status).toBe(200);
    await expect(replay.json()).resolves.toMatchObject({
      data: {
        outcome: 'submitted',
        submission: { submissionId, changed: false },
      },
    });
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
    const handlers = handlersWith({ submitDraft: async () => outcome });

    const response = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
      draftParameters(),
    );

    expect(response.status).toBe(status);
    expectPrivateNoStore(response);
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
    const handlers = handlersWith({ submitDraft: async () => outcome });

    const response = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
      draftParameters(),
    );

    expect(response.status).toBe(202);
    expect(response.headers.get('location')).toBe(validationRunPath);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: projectWorkshopAuthorSubmitDraftOutcomeTransport(outcome),
    });
  });

  it('never exposes validation snapshot or integrity identities to authors', async () => {
    const handlers = handlersWith({
      validateDraft: async () => passingRun,
      submitDraft: async () => createdOutcome,
    });

    const runResponse = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
      draftParameters(),
    );
    const submissionResponse = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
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
      'reportHash',
      'contentHash',
      'findings',
      'payload',
      'canonical',
    ]) {
      expect(serialized).not.toContain(`\"${privateField}\"`);
    }
  });

  it.each([
    [
      'malformed params before the query',
      '?unexpected=1',
      Promise.resolve({ draftId: 'not-a-v7', extra: 'value' }),
      404,
    ],
    ['an unexpected query', '?unexpected=', undefined, 400],
  ] as const)('rejects %s before the service', async (_label, query, params, status) => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = handlersWith({ validateDraft });

    const response = await handlers.validateDraft(
      jsonMutationRequest(`${draftValidationPath}${query}`, command),
      params ?? draftParameters(),
    );

    expect(response.status).toBe(status);
    expect(validateDraft).not.toHaveBeenCalled();
  });

  it('strips additive body fields from the versioned command', async () => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = handlersWith({ validateDraft });

    const response = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, {
        ...command,
        unexpected: true,
        data: { ...command.data, clientClaimedHash: 'untrusted' },
      }),
      draftParameters(),
    );

    expect(response.status).toBe(202);
    expect(validateDraft).toHaveBeenCalledWith(
      expect.any(Request),
      {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      },
      environment,
    );
  });

  it.each([
    ['a future schema', () => jsonMutationRequest(
      draftValidationPath,
      { ...command, schemaVersion: 2 },
    ), 400],
    ['a non-JSON media type', () => jsonMutationRequest(
      draftValidationPath,
      command,
      { headers: { 'Content-Type': 'text/plain' } },
    ), 415],
    ['a compressed body', () => jsonMutationRequest(
      draftValidationPath,
      command,
      { headers: { 'Content-Encoding': 'gzip' } },
    ), 415],
    ['a declared oversized body', () => jsonMutationRequest(
      draftValidationPath,
      command,
      { headers: { 'Content-Length': String(WORKSHOP_API_JSON_MAX_BYTES + 1) } },
    ), 413],
    ['an actual oversized body', () => jsonMutationRequest(draftValidationPath, {
      ...command,
      padding: 'x'.repeat(WORKSHOP_API_JSON_MAX_BYTES),
    }), 413],
    ['invalid UTF-8', () => workshopRequest(draftValidationPath, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        Origin: environment.PUBLIC_SITE_ORIGIN,
      },
      body: new Uint8Array([0x7b, 0xc3, 0x28, 0x7d]),
    }), 400],
  ] as const)('rejects %s with %s before the service', async (_label, request, status) => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = handlersWith({ validateDraft });

    const response = await handlers.validateDraft(request(), draftParameters());

    expect(response.status).toBe(status);
    expect(validateDraft).not.toHaveBeenCalled();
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
    const privateMessage = 'validation-service-detail-test-sentinel';
    const handlers = handlersWith({
      validateDraft: async () => {
        throw new WorkshopValidationError(code, privateMessage);
      },
    });

    const response = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
      draftParameters(),
    );
    const text = await response.text();

    expect(response.status).toBe(status);
    expect(JSON.parse(text)).toMatchObject({ schemaVersion: 1, data: { code } });
    expect(text).not.toContain(privateMessage);
  });

  it('returns a bounded 429 admission response with retry guidance', async () => {
    const handlers = handlersWith({
      validateDraft: async () => {
        throw new WorkshopValidationAdmissionError(59.2);
      },
    });

    const response = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
      draftParameters(),
    );

    expect(response.status).toBe(429);
    expect(response.headers.get('retry-after')).toBe('60');
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: 'SERVICE_UNAVAILABLE' },
    });
  });

  it.each([
    [
      'an unauthenticated identity',
      new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'private cookie contents'),
      401,
      'private cookie contents',
    ],
    [
      'a banned profile',
      new WorkshopIdentityError('PROFILE_BANNED', 'private moderation reason'),
      403,
      'private moderation reason',
    ],
    ['an unknown failure', new Error('private internal exception'), 503, 'private internal exception'],
  ] as const)('maps %s to %s without leaking its detail', async (_label, failure, status, detail) => {
    const reports = collectFailureReports();
    const handlers = handlersWith({
      validateDraft: async () => {
        throw failure;
      },
    });

    const response = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
      draftParameters(),
    );

    expect(response.status).toBe(status);
    await expect(response.text()).resolves.not.toContain(detail);
    expect(JSON.stringify(reports)).not.toContain(detail);
  });

  it('maps a malformed validation run to a reported 503', async () => {
    const reports = collectFailureReports();
    const handlers = handlersWith({ validateDraft: async () => ({ ...queuedRun, revision: -1 }) });

    const malformed = await handlers.validateDraft(
      jsonMutationRequest(draftValidationPath, command),
      draftParameters(),
    );

    await expectErrorEnvelope(malformed, 503, 'SERVICE_UNAVAILABLE');
    expect(reports.at(-1)).toMatchObject({
      operation: 'validate_draft',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'response_projection' },
    });
    expect(malformed.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);
  });

  it('maps a malformed submit outcome to a safe reported 503', async () => {
    const reports = collectFailureReports();
    const handlers = handlersWith({
      submitDraft: async () => ({
        outcome: 'validation_blocked',
        report: { internalReason: 'private SQL state' },
      } as never),
    });

    const malformed = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
      draftParameters(),
    );

    expect(malformed.status).toBe(503);
    await expect(malformed.text()).resolves.not.toContain('SQL state');
    expect(reports.at(-1)).toMatchObject({
      operation: 'submit_draft',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'response_projection' },
    });
    expect(malformed.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);
  });

  it('classifies an unknown submit failure by its phase without leaking it', async () => {
    const reports = collectFailureReports();
    const privateDetail = 'submit-draft-detail-test-sentinel';
    const handlers = handlersWith({
      submitDraft: async () => runFailurePhase('validation_snapshot', () => {
        throw Object.assign(new Error(privateDetail), {
          code: '23505',
          constraint: privateDetail,
        });
      }),
    });

    const unknown = await handlers.submitDraft(
      jsonMutationRequest(submissionPath, command),
      draftParameters(),
    );

    expect(unknown.status).toBe(503);
    const unknownBody = await unknown.text();
    expect(JSON.parse(unknownBody)).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
    expect(unknownBody).not.toContain(privateDetail);
    expect(reports.at(-1)).toMatchObject({
      operation: 'submit_draft',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: {
        kind: 'UnknownFailure',
        phase: 'validation_snapshot',
        classification: 'database_constraint',
        code: '23505',
        durationMs: expect.any(Number),
      },
    });
    expect(unknown.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);
    expect(JSON.stringify(reports)).not.toContain(privateDetail);
  });
});
