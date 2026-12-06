import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError, type WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopCallerLockedRequestIdentity,
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import { WorkshopModerationError } from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  enabledWorkshopEnvironment as environment,
  expectErrorEnvelope,
  expectPrivateNoStore,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  unobservedParams,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createPackageModerationHandlers } from './handlers';

type PackageModeration = typeof import('./moderation-commands');

const operations = vi.hoisted(() => ({
  softDeleteWorkshopPackage: vi.fn<PackageModeration['softDeleteWorkshopPackage']>(),
  restoreWorkshopPackage: vi.fn<PackageModeration['restoreWorkshopPackage']>(),
}));

vi.mock('./moderation-commands', () => operations);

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

const deletePath = `/workshop/api/admin/packages/${packageRecordId}`;
const restorePath = `${deletePath}/restore`;

function deleteRequest(body: unknown = deleteCommand()): Request {
  return jsonMutationRequest(deletePath, body, { method: 'DELETE' });
}

function restoreRequest(body: unknown = restoreCommand(), pathname = restorePath): Request {
  return jsonMutationRequest(pathname, body);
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

describe.each([
  ['softDeletePackage', () => deleteRequest()],
  ['restorePackage', () => restoreRequest({ malformed: true }, `${restorePath}?unexpected=1`)],
] as const)('Workshop moderation %s gates', (operation, buildRequest) => {
  it('runs the exact zone gate before the browser-mutation gate or identity resolution', async () => {
    const identity = requestIdentity();
    const evaluateMutationRequest = vi.fn(() => ({ ok: true as const }));
    const request = buildRequest();
    const routeParams = unobservedParams();

    const response = await handlers({
      requestIdentity: identity,
      evaluateMutationRequest,
      environment: { ...environment, ...inexactZoneFlagEnvironment },
    })[operation](request, routeParams);

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(routeParams.then).not.toHaveBeenCalled();
    expect(evaluateMutationRequest).not.toHaveBeenCalled();
    expect(identity.withCallerLockedMutationActor).not.toHaveBeenCalled();
  });

  it('hides a refused browser mutation before input or identity resolution', async () => {
    const identity = requestIdentity();
    const evaluateMutationRequest = vi.fn(() => ({
      ok: false as const,
      reason: 'ORIGIN_FORBIDDEN' as const,
    }));
    const request = buildRequest();
    const routeParams = unobservedParams();

    const response = await handlers({ requestIdentity: identity, evaluateMutationRequest })[operation](
      request,
      routeParams,
    );

    expect(response.status).toBe(404);
    expect(request.bodyUsed).toBe(false);
    expect(routeParams.then).not.toHaveBeenCalled();
    expect(evaluateMutationRequest).toHaveBeenCalledOnce();
    expect(identity.withCallerLockedMutationActor).not.toHaveBeenCalled();
  });
});

describe('Workshop moderation HTTP handlers', () => {
  it('soft-deletes a package through a private same-origin v1 response', async () => {
    const response = await handlers().softDeletePackage(
      deleteRequest(),
      params,
    );

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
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
      restoreRequest(obsoleteRestoreCommand()),
      params,
    );

    expect(response.status).toBe(400);
    expect(operations.restoreWorkshopPackage).not.toHaveBeenCalled();
  });

  it.each([
    ['a future version', { ...deleteCommand(), schemaVersion: 2 }],
    ['an empty reason', deleteCommand('')],
    ['a missing generation token', {
      schemaVersion: 1,
      data: {
        packageRecordId,
        expectedDeletedAt: null,
        reason: 'Missing generation token',
      },
    }],
    ['a path/body mismatch', {
      schemaVersion: 1,
      data: {
        ...deleteCommand().data,
        packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac39299',
      },
    }],
  ])('fails closed for %s', async (_label, input) => {
    const response = await handlers().softDeletePackage(deleteRequest(input), params);

    expect(response.status).toBe(400);
    expect(operations.softDeleteWorkshopPackage).not.toHaveBeenCalled();
  });

  it('makes absent and unauthorized packages the same 404 response', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_NOT_FOUND', 'private package fact'),
    );
    const absent = await handlers().softDeletePackage(
      deleteRequest(),
      params,
    );
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopIdentityError('PROFILE_BANNED', 'private moderation status'),
    );
    const unauthorized = await handlers().softDeletePackage(
      deleteRequest(),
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
    const response = await handlers().restorePackage(restoreRequest(), params);
    expect(response.status).toBe(409);
    expectPrivateNoStore(response);
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expect(response.text()).resolves.not.toContain('private timestamp');
  });

  it('maps mutation ID reuse to a safe v1 error-lineage conflict', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('MUTATION_ID_CONFLICT', 'private command fingerprint'),
    );
    const response = await handlers().softDeletePackage(
      deleteRequest(),
      params,
    );
    expect(response.headers.get('cross-origin-resource-policy')).toBe('same-origin');
    await expectErrorEnvelope(response, 409, 'MUTATION_ID_CONFLICT');
  });

  it('maps a stale active-generation delete token to the same safe conflict', async () => {
    operations.softDeleteWorkshopPackage.mockRejectedValueOnce(
      new WorkshopModerationError('PACKAGE_STATE_CONFLICT', 'private ABA state'),
    );
    const response = await handlers().softDeletePackage(
      deleteRequest(),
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
      deleteRequest(),
      params,
    );
    await expectErrorEnvelope(response, 503, 'SERVICE_UNAVAILABLE');
  });
});
