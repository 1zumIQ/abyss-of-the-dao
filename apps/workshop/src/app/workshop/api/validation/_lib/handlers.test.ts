import { afterEach, describe, expect, it, vi } from 'vitest';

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
import type { SanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure/contract';
import { reportWorkshopServerFailure } from '@daoyuan/workshop-observability/server';
import { runFailurePhase } from '@daoyuan/monitoring/failure-phase';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';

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

const mutationHandlerCases = [
  ['Draft validation', 'validateDraft', draftValidationPath],
  ['Draft submission', 'submitDraft', submissionPath],
] as const;

function collectFailureReports(): SanitizedWorkshopFailure[] {
  const reports: SanitizedWorkshopFailure[] = [];
  installWorkshopFailureReporter((error, context) => {
    const report = reportWorkshopServerFailure(error, 'cloudflare-worker', context);
    if (report) reports.push(report);
    return report;
  });
  return reports;
}

afterEach(() => installWorkshopFailureReporter(() => undefined));

describe('Workshop validation HTTP handlers', () => {
  it('checks the exact zone enable flag before the mutation boundary or request input', async () => {
    const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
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
        message: expect.any(String),
      },
    });
    await rejectedParams.catch(() => undefined);
  });

  it.each(mutationHandlerCases)(
    'maps invalid PUBLIC_SITE_ORIGIN to 503 before %s input or service resolution',
    async (_name, operation, pathname) => {
      const reports = collectFailureReports();
      const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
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
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        operation: operation === 'validateDraft' ? 'validate_draft' : 'submit_draft',
        httpStatus: 503,
        httpCode: 'SERVICE_UNAVAILABLE',
        error: { phase: 'mutation_boundary' },
      });
      expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
      expect(request.bodyUsed).toBe(false);
      expect(getRequestService).not.toHaveBeenCalled();
      await expect(response.json()).resolves.toEqual({
        schemaVersion: 1,
        data: {
          code: 'SERVICE_UNAVAILABLE',
          message: expect.any(String),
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
      const getRequestService = vi.fn<() => WorkshopValidationRequestService>();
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

  it('assembles a versioned Draft command from the body and URL', async () => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { expectedRevision: 7 },
    };
    const request = jsonRequest(draftValidationPath, command);

    const response = await handlers.validateDraft(request, draftParameters());

    expect(response.status).toBe(202);
    expect(response.headers.get('location')).toBe(validationRunPath);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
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

  it.each(mutationHandlerCases)(
    'reports %s initialization failures with their precise phase',
    async (_name, operation, pathname) => {
      const reports = collectFailureReports();
      const handlers = createWorkshopValidationHttpHandlers({
        environment,
        getRequestService: () => { throw new TypeError('private runtime configuration'); },
      });

      const response = await handlers[operation](
        jsonRequest(pathname, { schemaVersion: 1, data: { expectedRevision: 7 } }),
        draftParameters(),
      );

      expect(response.status).toBe(503);
      expect(await response.json()).toMatchObject({ data: { code: 'SERVICE_UNAVAILABLE' } });
      expect(reports).toHaveLength(1);
      expect(reports[0]).toMatchObject({
        operation: operation === 'validateDraft' ? 'validate_draft' : 'submit_draft',
        error: { phase: 'runtime_initialization', durationMs: expect.any(Number) },
      });
      expect(response.headers.get('X-Workshop-Failure-Id')).toBe(reports[0]!.failureId);
      expect(JSON.stringify(reports)).not.toContain('private runtime configuration');
    },
  );

  it.each([
    ['failed infrastructure', failedRun],
    ['blocked content', blockedRun],
  ] as const)('returns a persisted %s run as a successful run fact', async (_name, run) => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => run,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });

    const response = await handlers.validateDraft(
      jsonRequest(draftValidationPath, {
        schemaVersion: 1,
        data: { expectedRevision: 7 },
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
    const submitDraft = vi.fn<WorkshopValidationRequestService['submitDraft']>(
      async () => createdOutcome,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1 as const,
      data: { expectedRevision: 7 },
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
    const submitDraft = vi.fn<WorkshopValidationRequestService['submitDraft']>(
      async () => outcome,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ submitDraft }),
      environment,
    });

    const response = await handlers.submitDraft(
      jsonRequest(submissionPath, {
        schemaVersion: 1,
        data: { expectedRevision: 7 },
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
        data: { expectedRevision: 7 },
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
      data: { expectedRevision: 7 },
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
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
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

    expect(validateDraft).not.toHaveBeenCalled();
  });

  it('strips additive fields while rejecting future schemas and invalid transport', async () => {
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => queuedRun,
    );
    const handlers = createWorkshopValidationHttpHandlers({
      getRequestService: () => serviceWith({ validateDraft }),
      environment,
    });
    const command = {
      schemaVersion: 1,
      data: { expectedRevision: 7 },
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
      {
        schemaVersion: 1,
        data: { draftId, expectedRevision: 7 },
      },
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
    const privateMessage = 'validation-service-detail-test-sentinel';
    const validateDraft = vi.fn<WorkshopValidationRequestService['validateDraft']>(
      async () => {
        throw new WorkshopValidationError(
          code,
          privateMessage,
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
        data: { expectedRevision: 7 },
      }),
      draftParameters(),
    );
    const text = await response.text();

    expect(response.status).toBe(status);
    expect(text).toContain(code);
    expect(text).not.toContain(privateMessage);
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
        data: { expectedRevision: 7 },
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
    const reports = collectFailureReports();
    const command = {
      schemaVersion: 1 as const,
      data: { expectedRevision: 7 },
    };
    const handlerFor = (
      validateDraft: WorkshopValidationRequestService['validateDraft'],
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
    expect(reports.at(-1)).toMatchObject({
      operation: 'validate_draft',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'response_projection' },
    });
    expect(malformed.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);
    expect(JSON.stringify(reports)).not.toMatch(/private cookie|private moderation|private internal/u);
  });

  it('maps malformed and unknown submit outcomes to a safe 503 envelope', async () => {
    const reports = collectFailureReports();
    const command = {
      schemaVersion: 1 as const,
      data: { expectedRevision: 7 },
    };
    const handlerFor = (
      submitDraft: WorkshopValidationRequestService['submitDraft'],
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
    expect(malformed.status).toBe(503);
    await expect(malformed.text()).resolves.not.toContain('SQL state');
    expect(reports.at(-1)).toMatchObject({
      operation: 'submit_draft',
      httpStatus: 503,
      httpCode: 'SERVICE_UNAVAILABLE',
      error: { phase: 'response_projection' },
    });
    expect(malformed.headers.get('X-Workshop-Failure-Id')).toBe(reports.at(-1)!.failureId);

    const privateDetail = 'submit-draft-detail-test-sentinel';
    const unknown = await handlerFor(async () => {
      return runFailurePhase('validation_snapshot', () => {
        throw Object.assign(new Error(privateDetail), {
          code: '23505',
          constraint: privateDetail,
        });
      });
    }).submitDraft(
      jsonRequest(submissionPath, command),
      draftParameters(),
    );

    expect(unknown.status).toBe(503);
    const unknownBody = await unknown.text();
    expect(unknownBody).toContain('SERVICE_UNAVAILABLE');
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
