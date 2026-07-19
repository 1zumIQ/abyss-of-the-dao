import { describe, expect, it, jest } from '@jest/globals';

import { WorkshopIdentityError } from '@/modules/identity/domain';
import { WorkshopModerationError } from '@/modules/moderation/domain';
import type { WorkshopModerationRequestService } from '@/modules/moderation/server';

import { createWorkshopModerationHttpHandlers } from './handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39201';
const actorProfileId = '019b1022-8a8e-7a86-96e8-3d458ac39202';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const deletedAt = '2026-07-19T01:00:00.000Z';

function request(
  pathname: string,
  body: unknown,
  method: 'DELETE' | 'POST',
  requestOrigin = origin,
): Request {
  return new Request(`${origin}${pathname}`, {
    method,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: requestOrigin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify(body),
  });
}

function deleteCommand(reason = 'Policy violation') {
  return {
    schemaVersion: 1 as const,
    data: {
      packageRecordId,
      expectedDeletedAt: null,
      expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
      reason,
    },
  };
}

function restoreCommand(expectedDeletedAt = deletedAt) {
  return {
    schemaVersion: 1 as const,
    data: {
      packageRecordId,
      expectedDeletedAt,
      expectedUpdatedAt: expectedDeletedAt,
      reason: 'Appeal accepted',
    },
  };
}

function service(): WorkshopModerationRequestService {
  return {
    softDeletePackage: jest.fn(async () => ({
      value: {
        packageRecordId,
        packageId,
        deletedAt,
        deletedByProfileId: actorProfileId,
        updatedAt: deletedAt,
      },
      changed: true,
    })),
    restorePackage: jest.fn(async () => ({
      value: {
        packageRecordId,
        packageId,
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: '2026-07-19T02:00:00.000Z',
      },
      changed: true,
    })),
  };
}

function handlers(
  routeService = service(),
  overrides: Partial<Parameters<typeof createWorkshopModerationHttpHandlers>[0]> = {},
) {
  return {
    routeService,
    handlers: createWorkshopModerationHttpHandlers({
      getRequestService: () => routeService,
      evaluateMutationRequest: () => ({ ok: true }),
      environment,
      ...overrides,
    }),
  };
}

const params = Promise.resolve({ packageRecordId });

describe('Workshop moderation HTTP handlers', () => {
  it('soft-deletes a package through a private no-store V1 response', async () => {
    const refreshPublicPackageCache = jest.fn(async (_mutation: unknown) => undefined);
    const { handlers: http, routeService } = handlers(service(), {
      refreshPublicPackageCache,
    });
    const response = await http.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        value: {
          packageRecordId,
          packageId,
          deletedAt,
          updatedAt: deletedAt,
        },
        changed: true,
      },
    });
    expect(routeService.softDeletePackage).toHaveBeenCalledWith(
      expect.any(Request),
      deleteCommand(),
      environment,
    );
    expect(refreshPublicPackageCache).toHaveBeenCalledWith({
      value: {
        packageRecordId,
        packageId,
        deletedAt,
        updatedAt: deletedAt,
      },
      changed: true,
    });
  });

  it('restores only with the exact V1 CAS command', async () => {
    const { handlers: http, routeService } = handlers();
    const response = await http.restorePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}/restore`,
        restoreCommand(),
        'POST',
      ),
      params,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { value: { deletedAt: null }, changed: true },
    });
    expect(routeService.restorePackage).toHaveBeenCalledWith(
      expect.any(Request),
      restoreCommand(),
      environment,
    );
  });

  it('runs the exact zone and browser-mutation gates before service composition', async () => {
    const getRequestService = jest.fn(() => service());
    const evaluateMutationRequest = jest.fn(() => ({
      ok: false as const,
      reason: 'ORIGIN_FORBIDDEN' as const,
    }));
    const disabled = createWorkshopModerationHttpHandlers({
      getRequestService,
      evaluateMutationRequest,
      environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const disabledResponse = await disabled.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(disabledResponse.status).toBe(404);
    expect(evaluateMutationRequest).not.toHaveBeenCalled();
    expect(getRequestService).not.toHaveBeenCalled();

    const enabled = createWorkshopModerationHttpHandlers({
      getRequestService,
      evaluateMutationRequest,
      environment,
    });
    const deniedResponse = await enabled.softDeletePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}`,
        deleteCommand(),
        'DELETE',
        'https://foreign.example',
      ),
      params,
    );
    expect(deniedResponse.status).toBe(404);
    expect(evaluateMutationRequest).toHaveBeenCalledTimes(1);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('fails closed for future versions, empty reasons, and path/body mismatches', async () => {
    const { handlers: http, routeService } = handlers();
    const inputs = [
      { ...deleteCommand(), schemaVersion: 2 },
      deleteCommand(''),
      {
        schemaVersion: 1,
        data: {
          packageRecordId,
          expectedDeletedAt: null,
          reason: 'Missing generation token',
        },
      },
      {
        schemaVersion: 1,
        data: {
          ...deleteCommand().data,
          packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39299',
        },
      },
    ];
    for (const input of inputs) {
      const response = await http.softDeletePackage(
        request(`/workshop/api/admin/packages/${packageRecordId}`, input, 'DELETE'),
        params,
      );
      expect(response.status).toBe(400);
    }
    expect(routeService.softDeletePackage).not.toHaveBeenCalled();
  });

  it('makes absent and unauthorized packages the same 404 response', async () => {
    const absentService = service();
    jest.mocked(absentService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_NOT_FOUND', 'private package fact'),
    );
    const unauthorizedService = service();
    jest.mocked(unauthorizedService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopIdentityError('PROFILE_BANNED', 'private moderation status'),
    );

    const absent = await handlers(absentService).handlers.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    const unauthorized = await handlers(unauthorizedService).handlers.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(absent.status).toBe(404);
    expect(unauthorized.status).toBe(404);
    await expect(absent.text()).resolves.toBe(await unauthorized.text());
  });

  it('returns a no-store conflict without exposing internal errors', async () => {
    const routeService = service();
    jest.mocked(routeService.restorePackage).mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private timestamp'),
    );
    const response = await handlers(routeService).handlers.restorePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}/restore`,
        restoreCommand(),
        'POST',
      ),
      params,
    );
    expect(response.status).toBe(409);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.text()).resolves.not.toContain('private timestamp');
  });

  it('maps a stale active-generation delete token to the same safe conflict', async () => {
    const routeService = service();
    jest.mocked(routeService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private ABA state'),
    );
    const response = await handlers(routeService).handlers.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(response.status).toBe(409);
    await expect(response.text()).resolves.not.toContain('private ABA state');
  });

  it('projects integrity failures to a generic service-unavailable envelope', async () => {
    const routeService = service();
    jest.mocked(routeService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopModerationError(
        'MODERATION_DATA_INTEGRITY_FAILED',
        'private database state',
      ),
    );
    const response = await handlers(routeService).handlers.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: 'The Workshop moderation service is temporarily unavailable',
      },
    });
  });
});
