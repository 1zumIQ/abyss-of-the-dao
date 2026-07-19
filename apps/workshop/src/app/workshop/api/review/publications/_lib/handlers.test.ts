import { describe, expect, it, jest } from '@jest/globals';

import { WorkshopIdentityError } from '@/modules/identity/domain';

import {
  WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
  type WorkshopPublicationStatusDataV1,
} from './contracts';
import {
  createWorkshopPublicationHttpHandlers,
  type WorkshopPublicationRouteService,
} from './handlers';

const ids = Object.freeze({
  publication: '01890d57-02d8-7cc1-98a1-123456789a01',
  attempt: '01890d57-02d8-7cc1-98a1-123456789a02',
  profile: '01890d57-02d8-7cc1-98a1-123456789a03',
  clientRequest: '01890d57-02d8-7cc1-98a1-123456789a04',
});

function pendingStatus(): WorkshopPublicationStatusDataV1 {
  return {
    releasePublicationId: ids.publication,
    packageId: 'mod:pub_v1_aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa.example',
    version: '1.0.0',
    status: 'pending',
    canRetry: true,
    releaseId: null,
    attemptCount: 1,
    attempts: [{
      attemptId: ids.attempt,
      reason: 'initial',
      initiatedByProfileId: ids.profile,
      status: 'pending',
      createdAt: '2026-07-19T01:00:00.000Z',
      startedAt: null,
      finishedAt: null,
      failure: null,
    }],
    createdAt: '2026-07-19T01:00:00.000Z',
    updatedAt: '2026-07-19T01:00:00.000Z',
  };
}

function request(
  method: 'GET' | 'POST',
  options: Readonly<{ query?: string; body?: unknown }> = {},
): Request {
  return new Request(
    `https://daoyuan.example/workshop/api/review/publications/${ids.publication}${options.query ?? ''}`,
    {
      method,
      ...(options.body === undefined
        ? {}
        : {
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(options.body),
          }),
    },
  );
}

function createService(
  overrides: Partial<WorkshopPublicationRouteService> = {},
): WorkshopPublicationRouteService {
  return Object.freeze({
    getPublicationStatus: overrides.getPublicationStatus
      ?? (async () => pendingStatus()),
    retryPublication: overrides.retryPublication
      ?? (async () => ({ value: pendingStatus(), changed: true })),
  });
}

const params = Promise.resolve({ releasePublicationId: ids.publication });

function publicationServiceError(code: string, message: string): Error {
  return Object.assign(new Error(message), { code });
}

describe('Workshop publication HTTP handlers', () => {
  it('fails closed before resolving services when the Workshop zone is disabled', async () => {
    const getRequestService = jest.fn(() => {
      throw new Error('must not resolve');
    });
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      getRequestService,
    });

    const response = await handlers.getPublicationStatus(request('GET'), params);
    expect(response.status).toBe(404);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('awaits strict params and returns a private no-store status projection', async () => {
    const getPublicationStatus = jest.fn<
      WorkshopPublicationRouteService['getPublicationStatus']
    >(async () => pendingStatus());
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({ getPublicationStatus }),
    });

    const response = await handlers.getPublicationStatus(
      request('GET'),
      Promise.resolve({ releasePublicationId: ids.publication }),
    );
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('x-content-type-options')).toBe('nosniff');
    expect(response.headers.get('x-robots-tag')).toBe('noindex, nofollow, noarchive');
    expect(getPublicationStatus).toHaveBeenCalledWith(
      expect.any(Request),
      { releasePublicationId: ids.publication },
      expect.objectContaining({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' }),
    );
    await expect(response.json()).resolves.toEqual({
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: pendingStatus(),
    });
  });

  it('rejects malformed params, query keys, and GET bodies without resolving services', async () => {
    const getRequestService = jest.fn(() => createService());
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService,
    });

    const malformed = await handlers.getPublicationStatus(
      request('GET'),
      Promise.resolve({ releasePublicationId: 'not-a-publication' }),
    );
    const queried = await handlers.getPublicationStatus(
      request('GET', { query: '?include=objects' }),
      params,
    );
    const body = await handlers.getPublicationStatus(
      request('POST', { body: {} }),
      params,
    );
    expect(malformed.status).toBe(404);
    expect(queried.status).toBe(400);
    expect(body.status).toBe(400);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('creates or replays a path-bound idempotent manual retry', async () => {
    const retryPublication = jest.fn<
      WorkshopPublicationRouteService['retryPublication']
    >(async () => ({
      value: pendingStatus(),
      changed: true,
    }));
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({ retryPublication }),
    });
    const command = {
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        releasePublicationId: ids.publication,
        clientRequestId: ids.clientRequest,
      },
    };

    const created = await handlers.retryPublication(
      request('POST', { body: command }),
      params,
    );
    expect(created.status).toBe(201);
    expect(retryPublication).toHaveBeenCalledWith(
      expect.any(Request),
      command.data,
      expect.objectContaining({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' }),
    );

    retryPublication.mockResolvedValueOnce({
      value: pendingStatus(),
      changed: false,
    });
    const replayed = await handlers.retryPublication(
      request('POST', { body: command }),
      params,
    );
    expect(replayed.status).toBe(200);
  });

  it('rejects query, media, and path/body mismatches before mutation', async () => {
    const retryPublication = jest.fn(async () => ({
      value: pendingStatus(),
      changed: true,
    }));
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({ retryPublication }),
    });
    const validBody = {
      schemaVersion: WORKSHOP_PUBLICATION_HTTP_SCHEMA_VERSION,
      data: {
        releasePublicationId: ids.publication,
        clientRequestId: ids.clientRequest,
      },
    };
    const queried = await handlers.retryPublication(
      request('POST', { query: '?force=true', body: validBody }),
      params,
    );
    const unsupported = await handlers.retryPublication(
      new Request(request('POST').url, { method: 'POST', body: '{}' }),
      params,
    );
    const mismatched = await handlers.retryPublication(
      request('POST', {
        body: {
          ...validBody,
          data: {
            ...validBody.data,
            releasePublicationId: '01890d57-02d8-7cc1-98a1-123456789a05',
          },
        },
      }),
      params,
    );
    expect(queried.status).toBe(400);
    expect(unsupported.status).toBe(415);
    expect(mismatched.status).toBe(400);
    expect(retryPublication).not.toHaveBeenCalled();
  });

  it.each([
    [
      new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'cookie-secret'),
      401,
    ],
    [
      new WorkshopIdentityError('FORBIDDEN', 'moderation-secret'),
      403,
    ],
    [
      publicationServiceError('PUBLICATION_NOT_FOUND', 'private publication lookup'),
      404,
    ],
    [
      publicationServiceError('PUBLICATION_STATE_CONFLICT', 'private state details'),
      409,
    ],
  ])('maps safe service errors to %s without leaking details', async (error, status) => {
    const leaked = error.message;
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({
        getPublicationStatus: async () => {
          throw error;
        },
      }),
    });

    const response = await handlers.getPublicationStatus(request('GET'), params);
    expect(response.status).toBe(status);
    await expect(response.text()).resolves.not.toContain(leaked);
  });

  it('strips additive service fields from the public projection', async () => {
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({
        getPublicationStatus: async () => ({
          ...pendingStatus(),
          pathname: 'packages/internal/artifact.dymod',
        } as unknown as WorkshopPublicationStatusDataV1),
      }),
    });

    const response = await handlers.getPublicationStatus(request('GET'), params);
    expect(response.status).toBe(200);
    await expect(response.text()).resolves.not.toContain('packages/internal');
  });

  it('fails closed when a service returns an invalid known projection', async () => {
    const handlers = createWorkshopPublicationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' },
      getRequestService: () => createService({
        getPublicationStatus: async () => ({
          ...pendingStatus(),
          status: 'succeeded',
          canRetry: false,
          releaseId: null,
        } as unknown as WorkshopPublicationStatusDataV1),
      }),
    });

    const response = await handlers.getPublicationStatus(request('GET'), params);
    expect(response.status).toBe(503);
  });
});
