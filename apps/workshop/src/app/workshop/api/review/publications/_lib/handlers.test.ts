import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import * as Effect from 'effect/Effect';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import {
  collectFailureReports,
  enabledWorkshopEnvironment,
  expectPrivateNoStore,
  expectRefusedBeforeInput,
  jsonMutationRequest,
  unobservedParams,
  workshopRequest as request,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

const mocks = vi.hoisted(() => ({
  withActor: vi.fn<typeof import('@/app/workshop/_lib/read-only-request-identity').workshopReadOnlyRequestIdentity.withReadOnlyActor>(),
  hasWorkshopSession: vi.fn(),
  readStatus: vi.fn(),
  listOperations: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: {
    withReadOnlyActor: mocks.withActor,
  },
}));

vi.mock(import('@daoyuan/workshop-governance/identity/server/read-only-identity'), async (importOriginal) => ({
  ...await importOriginal(),
  hasWorkshopSession: mocks.hasWorkshopSession,
}));

vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({
    withMutationActor: vi.fn(),
  }),
}));

vi.mock('@daoyuan/publication/server/administration-read', () => ({
  readPublicationStatus: mocks.readStatus,
  listPublicationOperations: mocks.listOperations,
}));

vi.mock('@daoyuan/publication/server/manual-retry', async () => {
  const { z } = await import('zod');
  return {
    workshopPublicationRetryRequestSchema: z.strictObject({
      releasePublicationId: z.uuidv7(),
      clientRequestId: z.uuidv7(),
      terminalAttemptId: z.uuidv7().optional(),
    }),
    retryWorkshopPublication: mocks.retry,
  };
});

import {
  getWorkshopPublicationStatusHttpHandler,
  listWorkshopPublicationOperationsHttpHandler,
} from './read-handlers';
import { workshopPublicationRetryHttpHandler } from './retry-handler';
import { startCommittedPublicationWorkflow } from '@/platform/publication/workflow-start';

const ids = {
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  clientRequest: '01890d57-02d8-7cc1-98a1-123456789a03',
  profile: '01890d57-02d8-7cc1-98a1-123456789a04',
};
const transaction = {} as WorkshopDatabaseTransaction;
const actor: WorkshopActor = {
  profileId: ids.profile,
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};

function status() {
  return {
    releasePublicationId: ids.publication,
    packageId: `mod:${actor.publisherId}.example`,
    version: '1.0.0',
    status: 'pending' as const,
    canRetry: false as const,
    releaseId: null,
    attemptCount: 1,
    attempts: [{
      attemptId: ids.attempt,
      reason: 'initial' as const,
      status: 'pending' as const,
      createdAt: '2026-07-19T01:00:00.000Z',
      startedAt: null,
      finishedAt: null,
      failure: null,
    }],
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
  };
}

function storedStatus() {
  const visible = status();
  return {
    ...visible,
    attempts: visible.attempts.map((attempt) => ({
      ...attempt, initiatedByProfileId: ids.profile, releasePublicationId: ids.publication,
    })),
  };
}

const publicationPath = `/workshop/api/review/publications/${ids.publication}`;
const attemptsPath = `${publicationPath}/attempts`;

function retryRequest(data: unknown): Request {
  return jsonMutationRequest(attemptsPath, { schemaVersion: 1, data });
}

function publicationParameters(value = ids.publication) {
  return Promise.resolve({ releasePublicationId: value });
}

beforeEach(() => {
  vi.resetAllMocks();
  for (const [key, value] of Object.entries(enabledWorkshopEnvironment)) vi.stubEnv(key, value);
  mocks.withActor.mockImplementation(async (request, callback) => ({
    actor,
    result: await callback(actor, transaction, request.signal),
  }));
  mocks.readStatus.mockReturnValue(Effect.succeed(storedStatus()));
  mocks.listOperations.mockReturnValue(Effect.succeed({ items: [], nextCursor: null }));
  mocks.retry.mockResolvedValue({
    releasePublicationId: ids.publication,
    attemptId: ids.clientRequest,
    changed: true,
  });
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe.each([
  [
    'status',
    () => request(publicationPath),
    getWorkshopPublicationStatusHttpHandler,
  ],
  [
    'operations',
    () => request('/workshop/api/review/publications?packageType=mod'),
    (value: Request) => listWorkshopPublicationOperationsHttpHandler(value),
  ],
  [
    'retry',
    () => retryRequest({ clientRequestId: ids.clientRequest }),
    workshopPublicationRetryHttpHandler,
  ],
] as const)('Workshop publication %s zone gate', (_name, buildRequest, handler) => {
  it('fails closed before resolving identity, params, or bodies', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    const params = unobservedParams();
    const bodyRequest = buildRequest();

    const response = await handler(bodyRequest, params);

    await expectRefusedBeforeInput(response, { request: bodyRequest, params }, 404, 'NOT_FOUND', {
      outcomeUnknown: false,
    });
    expect(mocks.withActor).not.toHaveBeenCalled();
    expect(mocks.retry).not.toHaveBeenCalled();
  });
});

describe('Workshop publication HTTP handlers', () => {
  it.each([
    ['status', () => getWorkshopPublicationStatusHttpHandler(request(publicationPath), publicationParameters())],
    ['operations', () => listWorkshopPublicationOperationsHttpHandler(request('/workshop/api/review/publications'))],
  ] as const)('asks for sign-in only without a session on %s, and forbids a session without a Profile', async (_name, read) => {
    mocks.withActor.mockResolvedValue(null);
    mocks.hasWorkshopSession.mockResolvedValue(false);
    expect((await read()).status).toBe(401);

    mocks.hasWorkshopSession.mockResolvedValue(true);
    expect((await read()).status).toBe(403);
    expect(mocks.readStatus).not.toHaveBeenCalled();
    expect(mocks.listOperations).not.toHaveBeenCalled();
  });

  it('serves strict private status and operation projections through read identity', async () => {
    const detail = await getWorkshopPublicationStatusHttpHandler(
      request(publicationPath),
      publicationParameters(),
    );
    const operations = await listWorkshopPublicationOperationsHttpHandler(
      request('/workshop/api/review/publications?packageType=mod&limit=1'),
    );

    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual({ schemaVersion: 1, data: status() });
    expectPrivateNoStore(detail);
    expect(await operations.json()).toEqual({
      schemaVersion: 1,
      data: { items: [], nextCursor: null },
    });
    expect(mocks.listOperations).toHaveBeenCalledWith(transaction, {
      allowedPackageTypes: ['mod'], query: { packageType: 'mod', cursor: null, limit: 1 },
    });
  });

  it.each([
    ['a malformed publication id', () => getWorkshopPublicationStatusHttpHandler(
      request('/workshop/api/review/publications/not-an-id'),
      publicationParameters('not-an-id'),
    ), 404],
    ['an unknown query key', () => getWorkshopPublicationStatusHttpHandler(
      request(`${publicationPath}?extra=1`),
      publicationParameters(),
    ), 400],
    ['a status request body', () => getWorkshopPublicationStatusHttpHandler(
      request(publicationPath, { method: 'POST', body: 'unexpected' }),
      publicationParameters(),
    ), 400],
    ['a non-JSON retry', () => workshopPublicationRetryHttpHandler(
      jsonMutationRequest(attemptsPath, 'unexpected', { headers: { 'Content-Type': 'text/plain' } }),
      publicationParameters(),
    ), 415],
  ] as const)('rejects %s before reading or retrying', async (_label, respond, status) => {
    const response = await respond();

    expect(response.status).toBe(status);
    expect(mocks.readStatus).not.toHaveBeenCalled();
    expect(mocks.retry).not.toHaveBeenCalled();
  });

  it('creates or replays a path-bound retry with a durable receipt', async () => {
    const created = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest }),
      publicationParameters(),
    );
    const createdBody = await created.json();

    expect(created.status).toBe(201);
    expect(createdBody).toEqual({
      schemaVersion: 1,
      data: {
        releasePublicationId: ids.publication,
        attemptId: ids.clientRequest,
        changed: true,
      },
    });
    expect(mocks.retry).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Request),
      { releasePublicationId: ids.publication, clientRequestId: ids.clientRequest },
      process.env,
      startCommittedPublicationWorkflow,
    );

    mocks.retry.mockResolvedValue({
      releasePublicationId: ids.publication,
      attemptId: ids.clientRequest,
      changed: false,
    });
    const replay = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest }),
      publicationParameters(),
    );
    expect(replay.status).toBe(200);
    expect(await replay.json()).toEqual({
      schemaVersion: 1,
      data: {
        releasePublicationId: ids.publication,
        attemptId: ids.clientRequest,
        changed: false,
      },
    });
  });

  it('forwards the terminal attempt a recovery acknowledges', async () => {
    const response = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest, terminalAttemptId: ids.attempt }),
      publicationParameters(),
    );

    expect(response.status).toBe(201);
    expect(mocks.retry).toHaveBeenCalledWith(
      expect.anything(),
      expect.any(Request),
      {
        releasePublicationId: ids.publication,
        clientRequestId: ids.clientRequest,
        terminalAttemptId: ids.attempt,
      },
      process.env,
      startCommittedPublicationWorkflow,
    );
  });

  it.each([
    ['a lost post-commit dispatch', () => mocks.retry.mockRejectedValueOnce(
      new WorkshopMutationOutcomeUnknownError(new Error('dispatch unavailable')),
    )],
    ['an unpresentable receipt', () => mocks.retry.mockResolvedValueOnce({
      releasePublicationId: ids.publication,
      changed: true,
    })],
  ])('marks %s as an unknown outcome', async (_label, arrange) => {
    arrange();

    const response = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest }),
      publicationParameters(),
    );

    expect(response.status).toBe(503);
    expect(await response.json()).toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });
  });

  it('fails closed when a read operation returns an invalid known projection', async () => {
    mocks.readStatus.mockReturnValue(Effect.succeed({ ...storedStatus(), canRetry: true }));

    const response = await getWorkshopPublicationStatusHttpHandler(
      request(publicationPath),
      publicationParameters(),
    );

    expect(response.status).toBe(503);
  });

  it('correlates a status failure with its publication without exposing diagnostics in the response', async () => {
    const error = new Error('database details');
    mocks.readStatus.mockReturnValueOnce(Effect.fail(error));
    const reported = collectFailureReports();
    const response = await getWorkshopPublicationStatusHttpHandler(
      request(publicationPath),
      publicationParameters(),
    );
    expect(reported).toEqual([expect.objectContaining({
      workItemId: ids.publication, operation: 'get_publication_status', httpStatus: 503,
      failureId: response.headers.get('X-Workshop-Failure-Id'),
    })]);
    expect(await response.text()).not.toMatch(/database details|workItemId/u);
  });
});
