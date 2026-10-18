import { describe, expect, it, vi } from 'vitest';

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
const mutationId = '019b1022-8a8e-7a86-96e8-3d458ac39203';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const deletedAt = '2026-07-19T01:00:00.000Z';
const allowPrimarySession = vi.fn(async () => undefined);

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
    schemaVersion: 2 as const,
    data: {
      mutationId,
      packageRecordId,
      expectedAvailability: 'available' as const,
      expectedAvailabilityRevision: 8,
      expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      reason,
    },
  };
}

function restoreCommand() {
  return {
    schemaVersion: 2 as const,
    data: {
      mutationId,
      packageRecordId,
      expectedAvailability: 'withdrawn' as const,
      expectedAvailabilityRevision: 9,
      expectedAvailabilityUpdatedAt: deletedAt,
      reason: 'Appeal accepted',
    },
  };
}

function legacyRestoreCommand(expectedDeletedAt = deletedAt) {
  return {
    schemaVersion: 1 as const,
    data: {
      packageRecordId,
      expectedDeletedAt,
      expectedUpdatedAt: expectedDeletedAt,
      reason: 'Legacy appeal accepted',
    },
  };
}

function service(): WorkshopModerationRequestService {
  return {
    softDeletePackage: vi.fn(async (_request, command) => ({
      sourceCommandSchemaVersion: command.schemaVersion,
      mutationId: command.schemaVersion === 2 ? command.data.mutationId : null,
      state: {
        packageRecordId,
        packageId,
        availability: 'withdrawn' as const,
        availabilityRevision: 9,
        availabilityUpdatedAt: deletedAt,
        deletedAt,
        deletedByProfileId: actorProfileId,
        updatedAt: deletedAt,
      },
      changed: true,
    })),
    restorePackage: vi.fn(async (_request, command) => ({
      sourceCommandSchemaVersion: command.schemaVersion,
      mutationId: command.schemaVersion === 2 ? command.data.mutationId : null,
      state: {
        packageRecordId,
        packageId,
        availability: 'available' as const,
        availabilityRevision: 10,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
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
      requirePrimarySession:
        overrides.requirePrimarySession ?? allowPrimarySession,
    }),
  };
}

const params = Promise.resolve({ packageRecordId });

describe('Workshop moderation HTTP handlers', () => {
  it('soft-deletes a package through a private same-origin V2 response', async () => {
    const { handlers: http, routeService } = handlers();
    const response = await http.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 2,
      data: {
        sourceCommandSchemaVersion: 2,
        mutationId,
        changed: true,
        state: {
          packageRecordId,
          packageId,
          availability: 'withdrawn',
          availabilityRevision: 9,
          availabilityUpdatedAt: deletedAt,
          deletedAt,
          updatedAt: deletedAt,
        },
      },
    });
    expect(routeService.softDeletePackage).toHaveBeenCalledWith(
      expect.any(Request),
      deleteCommand(),
      environment,
    );
  });

  it('accepts an exact legacy V1 command while writing only the V2 response', async () => {
    const { handlers: http, routeService } = handlers();
    const response = await http.restorePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}/restore`,
        legacyRestoreCommand(),
        'POST',
      ),
      params,
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 2,
      data: {
        sourceCommandSchemaVersion: 1,
        mutationId: null,
        state: {
          availability: 'available',
          availabilityRevision: 10,
          deletedAt: null,
        },
        changed: true,
      },
    });
    expect(routeService.restorePackage).toHaveBeenCalledWith(
      expect.any(Request),
      legacyRestoreCommand(),
      environment,
    );
  });

  it('runs the exact zone and browser-mutation gates before service composition', async () => {
    const getRequestService = vi.fn(() => service());
    const evaluateMutationRequest = vi.fn(() => ({
      ok: false as const,
      reason: 'ORIGIN_FORBIDDEN' as const,
    }));
    const disabled = createWorkshopModerationHttpHandlers({
      getRequestService,
      requirePrimarySession: allowPrimarySession,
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
      requirePrimarySession: allowPrimarySession,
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
      { ...deleteCommand(), schemaVersion: 3 },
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
        schemaVersion: 2,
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
    vi.mocked(absentService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_NOT_FOUND', 'private package fact'),
    );
    const unauthorizedService = service();
    vi.mocked(unauthorizedService.softDeletePackage).mockRejectedValueOnce(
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
    expect(absent.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(absent.text()).resolves.toBe(await unauthorized.text());
  });

  it('returns a no-store conflict without exposing internal errors', async () => {
    const routeService = service();
    vi.mocked(routeService.restorePackage).mockRejectedValueOnce(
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
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.text()).resolves.not.toContain('private timestamp');
  });

  it('maps mutation ID reuse to a safe V1 error-lineage conflict', async () => {
    const routeService = service();
    vi.mocked(routeService.softDeletePackage).mockRejectedValueOnce(
      new WorkshopModerationError('MUTATION_ID_CONFLICT', 'private command fingerprint'),
    );
    const response = await handlers(routeService).handlers.softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(response.status).toBe(409);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'MUTATION_ID_CONFLICT',
        message: 'The Workshop package moderation mutation ID is already in use',
      },
    });
  });

  it('maps a stale active-generation delete token to the same safe conflict', async () => {
    const routeService = service();
    vi.mocked(routeService.softDeletePackage).mockRejectedValueOnce(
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
    vi.mocked(routeService.softDeletePackage).mockRejectedValueOnce(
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
