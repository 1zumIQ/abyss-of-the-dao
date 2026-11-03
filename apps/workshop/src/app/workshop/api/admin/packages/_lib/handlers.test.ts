import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopCallerLockedRequestIdentity,
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { WorkshopModerationError } from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createPackageModerationHandlers } from './handlers';

type PackageModeration = typeof import('./moderation-commands');

const operations = vi.hoisted(() => ({
  softDeleteWorkshopPackage: vi.fn<PackageModeration['softDeleteWorkshopPackage']>(),
  restoreWorkshopPackage: vi.fn<PackageModeration['restoreWorkshopPackage']>(),
}));

vi.mock('./moderation-commands', () => operations);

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
const transaction = {} as WorkshopDatabaseTransaction;
const moderator: WorkshopActor = {
  profileId: actorProfileId,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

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
    schemaVersion: 1 as const,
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

function obsoleteRestoreCommand(expectedDeletedAt = deletedAt) {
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

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction>
  & WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => moderator),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => {
      throw new Error('Moderation must take the actor Profile lock itself');
    }),
    withCallerLockedMutationActor: vi.fn(async (_request, mutation) => {
      const decision = await mutation(moderator, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor: moderator,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    }),
  };
}

beforeEach(() => {
  operations.softDeleteWorkshopPackage.mockReset().mockResolvedValue({
    registryRequestId: null,
    mutation: {
      sourceCommandSchemaVersion: 1,
      mutationId,
      state: {
        packageRecordId,
        packageId,
        availability: 'withdrawn',
        availabilityRevision: 9,
        availabilityUpdatedAt: deletedAt,
        deletedAt,
        deletedByProfileId: actorProfileId,
        updatedAt: deletedAt,
      },
      changed: true,
    },
  });
  operations.restoreWorkshopPackage.mockReset().mockResolvedValue({
    registryRequestId: null,
    mutation: {
      sourceCommandSchemaVersion: 1,
      mutationId,
      state: {
        packageRecordId,
        packageId,
        availability: 'available',
        availabilityRevision: 10,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        deletedAt: null,
        deletedByProfileId: null,
        updatedAt: '2026-07-19T02:00:00.000Z',
      },
      changed: true,
    },
  });
});

function handlers(
  overrides: Partial<Parameters<typeof createPackageModerationHandlers>[0]> = {},
) {
  return createPackageModerationHandlers({
    requestIdentity: requestIdentity(),
    evaluateMutationRequest: () => ({ ok: true }),
    environment,
    ...overrides,
    requirePrimarySession:
      overrides.requirePrimarySession ?? allowPrimarySession,
  });
}

const params = Promise.resolve({ packageRecordId });

describe('Workshop moderation HTTP handlers', () => {
  it('soft-deletes a package through a private same-origin v1 response', async () => {
    const response = await handlers().softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        sourceCommandSchemaVersion: 1,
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
    expect(operations.softDeleteWorkshopPackage).toHaveBeenCalledWith(
      moderator,
      transaction,
      deleteCommand(),
    );
  });

  it('rejects the obsolete pre-rebaseline command structure', async () => {
    const response = await handlers().restorePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}/restore`,
        obsoleteRestoreCommand(),
        'POST',
      ),
      params,
    );

    expect(response.status).toBe(400);
    expect(operations.restoreWorkshopPackage).not.toHaveBeenCalled();
  });

  it('runs the exact zone and browser-mutation gates before identity resolution', async () => {
    const identity = requestIdentity();
    const evaluateMutationRequest = vi.fn(() => ({
      ok: false as const,
      reason: 'ORIGIN_FORBIDDEN' as const,
    }));
    const disabled = createPackageModerationHandlers({
      requestIdentity: identity,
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
    expect(identity.withCallerLockedMutationActor).not.toHaveBeenCalled();

    const enabled = createPackageModerationHandlers({
      requestIdentity: identity,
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
    expect(identity.withCallerLockedMutationActor).not.toHaveBeenCalled();

    const deniedMalformedResponse = await enabled.restorePackage(
      request(
        `/workshop/api/admin/packages/${packageRecordId}/restore?unexpected=1`,
        { malformed: true },
        'POST',
        'https://foreign.example',
      ),
      params,
    );
    expect(deniedMalformedResponse.status).toBe(404);
    expect(evaluateMutationRequest).toHaveBeenCalledTimes(2);
  });

  it('fails closed for future versions, empty reasons, and path/body mismatches', async () => {
    const http = handlers();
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
    expect(operations.softDeleteWorkshopPackage).not.toHaveBeenCalled();
  });

  it('makes absent and unauthorized packages the same 404 response', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_NOT_FOUND', 'private package fact'),
    );
    const absent = await handlers().softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopIdentityError('PROFILE_BANNED', 'private moderation status'),
    );
    const unauthorized = await handlers().softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(absent.status).toBe(404);
    expect(unauthorized.status).toBe(404);
    expect(absent.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(absent.text()).resolves.toBe(await unauthorized.text());
  });

  it('returns a no-store conflict without exposing internal errors', async () => {
    operations.restoreWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private timestamp'),
    );
    const response = await handlers().restorePackage(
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

  it('maps mutation ID reuse to a safe v1 error-lineage conflict', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('MUTATION_ID_CONFLICT', 'private command fingerprint'),
    );
    const response = await handlers().softDeletePackage(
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
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private ABA state'),
    );
    const response = await handlers().softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(response.status).toBe(409);
    await expect(response.text()).resolves.not.toContain('private ABA state');
  });

  it('projects integrity failures to a generic service-unavailable envelope', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError(
        'MODERATION_DATA_INTEGRITY_FAILED',
        'private database state',
      ),
    );
    const response = await handlers().softDeletePackage(
      request(`/workshop/api/admin/packages/${packageRecordId}`, deleteCommand(), 'DELETE'),
      params,
    );
    expect(response.status).toBe(503);
    await expect(response.json()).resolves.toEqual({
      schemaVersion: 1,
      data: {
        code: 'SERVICE_UNAVAILABLE',
        message: expect.any(String),
      },
    });
  });
});
