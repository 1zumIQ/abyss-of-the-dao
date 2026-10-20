import { describe, expect, it, vi } from 'vitest';

import {
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
} from '@/modules/moderation/domain';
import type {
  WorkshopPackageReleaseModerationRequestService,
  WorkshopPackageReleaseReadRequestService,
} from '@/modules/moderation/server';

import {
  createWorkshopPackageReleaseHttpHandlers,
} from './release-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const ids = {
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac39801',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39802',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39803',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39804',
} as const;
const packageId = 'dlc:daoyuan.snow';
const allowPrimarySession = vi.fn(async () => undefined);

function command() {
  return yankWorkshopPackageReleaseCommandCodec.encode({
    mutationId: ids.mutation,
    packageRecordId: ids.packageRecord,
    releaseId: ids.release,
    expectedAvailability: 'available',
    expectedAvailabilityRevision: 0,
    expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
    reason: 'Security review',
  });
}

function request(body: unknown, pathname = ''): Request {
  return new Request(
    `${origin}/workshop/api/admin/packages/${ids.packageRecord}/releases/${ids.release}${pathname}`,
    {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    },
  );
}

function service(): WorkshopPackageReleaseModerationRequestService {
  return {
    yankRelease: vi.fn(async () => ({
      mutationId: ids.mutation,
      changed: true,
      state: {
        packageRecordId: ids.packageRecord,
        packageId,
        releaseId: ids.release,
        version: '1.2.3',
        publishedAt: '2026-07-19T00:00:00.000Z',
        availability: 'yanked' as const,
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
        yankedAt: '2026-07-19T01:00:00.000Z',
        yankedByProfileId: ids.profile,
      },
    })),
    restoreRelease: vi.fn(async () => ({
      mutationId: ids.mutation,
      changed: true,
      state: {
        packageRecordId: ids.packageRecord,
        packageId,
        releaseId: ids.release,
        version: '1.2.3',
        publishedAt: '2026-07-19T00:00:00.000Z',
        availability: 'available' as const,
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        yankedAt: null,
        yankedByProfileId: null,
      },
    })),
  };
}

const readService: WorkshopPackageReleaseReadRequestService = {
  readPackageReleases: vi.fn(async () => null),
};

function handlers(
  routeService = service(),
  overrides: Partial<
    Parameters<typeof createWorkshopPackageReleaseHttpHandlers>[0]
  > = {},
) {
  return {
    routeService,
    http: createWorkshopPackageReleaseHttpHandlers({
      getModerationRequestService: () => routeService,
      getReadRequestService: () => readService,
      evaluateMutationRequest: () => ({ ok: true }),
      environment,
      ...overrides,
      requirePrimarySession:
        overrides.requirePrimarySession ?? allowPrimarySession,
    }),
  };
}

const params = Promise.resolve({
  packageRecordId: ids.packageRecord,
  releaseId: ids.release,
});

describe('Workshop PackageRelease moderation HTTP handlers', () => {
  it('yanks an exact Release with a private actor-free V1 response', async () => {
    const { http, routeService } = handlers();
    const response = await http.yankRelease(request(command()), params);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('vercel-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        mutationId: ids.mutation,
        changed: true,
        state: {
          packageRecordId: ids.packageRecord,
          packageId,
          releaseId: ids.release,
          version: '1.2.3',
          publishedAt: '2026-07-19T00:00:00.000Z',
          availability: 'yanked',
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          yankedAt: '2026-07-19T01:00:00.000Z',
        },
      },
    });
    expect(routeService.yankRelease).toHaveBeenCalledWith(
      expect.any(Request),
      command(),
      environment,
    );
  });

  it('fails closed before service composition for zone, future schema, and IDs', async () => {
    const getRequestService = vi.fn(() => service());
    const disabled = handlers(service(), {
      getModerationRequestService: getRequestService,
      environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    }).http;
    await expect(disabled.yankRelease(request(command()), params))
      .resolves.toMatchObject({ status: 404 });
    expect(getRequestService).not.toHaveBeenCalled();

    const { http, routeService } = handlers();
    const invalidInputs = [
      { ...command(), schemaVersion: 2 },
      {
        ...command(),
        data: { ...command().data, releaseId: ids.packageRecord },
      },
    ];
    for (const body of invalidInputs) {
      const response = await http.yankRelease(request(body), params);
      expect(response.status).toBe(400);
    }
    expect(routeService.yankRelease).not.toHaveBeenCalled();
  });

  it.each([
    ['RELEASE_NOT_FOUND', 404, 'NOT_FOUND'],
    ['RELEASE_STATE_CONFLICT', 409, 'RELEASE_STATE_CONFLICT'],
    ['MUTATION_ID_CONFLICT', 409, 'MUTATION_ID_CONFLICT'],
    ['RELEASE_MODERATION_DATA_INTEGRITY_FAILED', 503, 'SERVICE_UNAVAILABLE'],
  ] as const)('maps %s without exposing release internals', async (code, status, publicCode) => {
    const routeService = service();
    vi.mocked(routeService.yankRelease).mockRejectedValueOnce(
      new WorkshopReleaseModerationError(code, 'private detail'),
    );
    const response = await handlers(routeService).http.yankRelease(
      request(command()),
      params,
    );
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: publicCode },
    });
  });

  it('maps release mutation ID reuse with the release-family message', async () => {
    const routeService = service();
    vi.mocked(routeService.yankRelease).mockRejectedValueOnce(
      new WorkshopReleaseModerationError('MUTATION_ID_CONFLICT', 'private detail'),
    );
    const response = await handlers(routeService).http.yankRelease(
      request(command()),
      params,
    );
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'MUTATION_ID_CONFLICT',
        message: 'The Workshop moderation mutation ID is already in use',
      },
    });
  });
});
