import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import { WorkshopMutationOutcomeUnknownError } from '@daoyuan/workshop-governance/identity/server/mutation-outcome';
import { installWorkshopFailureReporter } from '@daoyuan/workshop-observability/server/reporter';
import { createSanitizedWorkshopFailure } from '@daoyuan/workshop-observability/failure';

const mocks = vi.hoisted(() => ({
  readActor: vi.fn(),
  readStatus: vi.fn(),
  listOperations: vi.fn(),
  retry: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: {
    readActor: mocks.readActor,
    withReadOnlyActor: vi.fn(),
  },
}));

vi.mock('@/app/workshop/_lib/request-identity-runtime', () => ({
  createWorkshopRegistryBackedRequestIdentity: () => ({
    withMutationActor: vi.fn(),
  }),
}));

vi.mock('@/platform/review/publication-reads', () => ({
  readWorkshopPublicationStatus: mocks.readStatus,
  listWorkshopPublicationOperations: mocks.listOperations,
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

function request(pathname: string, init: RequestInit = {}): Request {
  return new Request(`https://daoyuan.example${pathname}`, init);
}

function retryRequest(data: unknown): Request {
  return request(`/workshop/api/review/publications/${ids.publication}/attempts`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: 'https://daoyuan.example',
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

function publicationParameters(value = ids.publication) {
  return Promise.resolve({ releasePublicationId: value });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  vi.stubEnv('PUBLIC_SITE_ORIGIN', 'https://daoyuan.example');
  mocks.readActor.mockResolvedValue(actor);
  mocks.readStatus.mockResolvedValue(status());
  mocks.listOperations.mockResolvedValue({ items: [], nextCursor: null });
  mocks.retry.mockResolvedValue({
    releasePublicationId: ids.publication,
    attemptId: ids.clientRequest,
    changed: true,
  });
});

afterEach(() => {
  installWorkshopFailureReporter(() => undefined);
  vi.unstubAllEnvs();
});

describe('Workshop publication HTTP handlers', () => {
  it('fails closed before resolving identity, params, or bodies', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    const rejectedParams = Promise.reject(new Error('must not be observed'));
    const bodyRequest = retryRequest({ clientRequestId: ids.clientRequest });

    const [statusResponse, retryResponse] = await Promise.all([
      getWorkshopPublicationStatusHttpHandler(
        request(`/workshop/api/review/publications/${ids.publication}`),
        rejectedParams,
      ),
      workshopPublicationRetryHttpHandler(bodyRequest, rejectedParams),
    ]);
    rejectedParams.catch(() => undefined);

    expect(statusResponse.status).toBe(404);
    expect(retryResponse.status).toBe(404);
    expect(bodyRequest.bodyUsed).toBe(false);
    expect(mocks.readActor).not.toHaveBeenCalled();
    expect(mocks.retry).not.toHaveBeenCalled();
  });

  it('serves strict private status and operation projections through read identity', async () => {
    const detail = await getWorkshopPublicationStatusHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}`),
      publicationParameters(),
    );
    const operations = await listWorkshopPublicationOperationsHttpHandler(
      request('/workshop/api/review/publications?packageType=mod&limit=1'),
    );

    expect(detail.status).toBe(200);
    expect(await detail.json()).toEqual({ schemaVersion: 1, data: status() });
    expect(detail.headers.get('cache-control')).toBe('private, no-store');
    expect(await operations.json()).toEqual({
      schemaVersion: 1,
      data: { items: [], nextCursor: null },
    });
    expect(mocks.listOperations).toHaveBeenCalledWith(actor, {
      packageType: 'mod',
      cursor: null,
      limit: 1,
    });
  });

  it('rejects malformed params, query keys, GET bodies, and retry media types', async () => {
    const malformedParam = await getWorkshopPublicationStatusHttpHandler(
      request('/workshop/api/review/publications/not-an-id'),
      publicationParameters('not-an-id'),
    );
    const query = await getWorkshopPublicationStatusHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}?extra=1`),
      publicationParameters(),
    );
    const getBody = await getWorkshopPublicationStatusHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}`, {
        method: 'POST',
        body: 'unexpected',
      }),
      publicationParameters(),
    );
    const media = await workshopPublicationRetryHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}/attempts`, {
        method: 'POST',
        headers: {
          'Content-Type': 'text/plain',
          Origin: 'https://daoyuan.example',
          'Sec-Fetch-Site': 'same-origin',
        },
        body: 'unexpected',
      }),
      publicationParameters(),
    );

    expect(malformedParam.status).toBe(404);
    expect(query.status).toBe(400);
    expect(getBody.status).toBe(400);
    expect(media.status).toBe(415);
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

  it('marks post-commit dispatch and receipt presentation failures as unknown', async () => {
    mocks.retry.mockRejectedValueOnce(
      new WorkshopMutationOutcomeUnknownError(new Error('dispatch unavailable')),
    );
    const dispatchFailure = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest }),
      publicationParameters(),
    );
    expect(dispatchFailure.status).toBe(503);
    expect(await dispatchFailure.json()).toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });

    mocks.retry.mockResolvedValueOnce({
      releasePublicationId: ids.publication,
      changed: true,
    });
    const presentationFailure = await workshopPublicationRetryHttpHandler(
      retryRequest({ clientRequestId: ids.clientRequest }),
      publicationParameters(),
    );
    expect(presentationFailure.status).toBe(503);
    expect(await presentationFailure.json()).toMatchObject({
      data: { code: 'SERVICE_UNAVAILABLE', outcomeUnknown: true },
    });
  });

  it('fails closed when a read operation returns an invalid known projection', async () => {
    mocks.readStatus.mockResolvedValue({ ...status(), canRetry: true });

    const response = await getWorkshopPublicationStatusHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}`),
      publicationParameters(),
    );

    expect(response.status).toBe(503);
  });

  it('correlates a status failure with its publication without exposing diagnostics in the response', async () => {
    const error = new Error('database details');
    mocks.readStatus.mockRejectedValueOnce(error);
    const reported: unknown[] = [];
    installWorkshopFailureReporter((caught, context) => {
      expect(caught).toBe(error);
      const failure = createSanitizedWorkshopFailure(caught, 'cloudflare-worker', context);
      reported.push(failure);
      return failure;
    });
    const response = await getWorkshopPublicationStatusHttpHandler(
      request(`/workshop/api/review/publications/${ids.publication}`),
      publicationParameters(),
    );
    expect(reported).toEqual([expect.objectContaining({
      workItemId: ids.publication, operation: 'get_publication_status', httpStatus: 503,
      failureId: response.headers.get('X-Workshop-Failure-Id'),
    })]);
    expect(await response.text()).not.toMatch(/database details|workItemId/u);
  });
});
