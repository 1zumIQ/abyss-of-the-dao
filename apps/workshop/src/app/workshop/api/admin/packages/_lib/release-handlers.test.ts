import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopCallerLockedRequestIdentity,
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import {
  WorkshopReleaseModerationError,
  yankWorkshopPackageReleaseCommandCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createReleaseModerationHandlers } from './release-handlers';

type ReleaseModeration = typeof import('./moderation-commands');

const operations = vi.hoisted(() => ({
  yankWorkshopPackageRelease: vi.fn<ReleaseModeration['yankWorkshopPackageRelease']>(),
  restoreWorkshopPackageRelease: vi.fn<ReleaseModeration['restoreWorkshopPackageRelease']>(),
}));

vi.mock('./moderation-commands', () => operations);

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
const transaction = {} as WorkshopDatabaseTransaction;
const moderator: WorkshopActor = {
  profileId: ids.profile,
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};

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
  operations.yankWorkshopPackageRelease.mockReset().mockResolvedValue({
    registryRequestId: null,
    mutation: {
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
        yankedByProfileId: ids.profile,
      },
    },
  });
  operations.restoreWorkshopPackageRelease.mockReset().mockResolvedValue({
    registryRequestId: null,
    mutation: {
      mutationId: ids.mutation,
      changed: true,
      state: {
        packageRecordId: ids.packageRecord,
        packageId,
        releaseId: ids.release,
        version: '1.2.3',
        publishedAt: '2026-07-19T00:00:00.000Z',
        availability: 'available',
        availabilityRevision: 2,
        availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
        yankedAt: null,
        yankedByProfileId: null,
      },
    },
  });
});

function handlers(
  overrides: Partial<Parameters<typeof createReleaseModerationHandlers>[0]> = {},
) {
  return createReleaseModerationHandlers({
    requestIdentity: requestIdentity(),
    evaluateMutationRequest: () => ({ ok: true }),
    environment,
    ...overrides,
    requirePrimarySession:
      overrides.requirePrimarySession ?? allowPrimarySession,
  });
}

const params = Promise.resolve({
  packageRecordId: ids.packageRecord,
  releaseId: ids.release,
});

describe('Workshop PackageRelease moderation HTTP handlers', () => {
  it('yanks an exact Release with a private actor-free V1 response', async () => {
    const response = await handlers().yankRelease(request(command()), params);

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(response.headers.get('cloudflare-cdn-cache-control')).toBe('no-store');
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
    expect(operations.yankWorkshopPackageRelease).toHaveBeenCalledWith(
      moderator,
      transaction,
      command(),
    );
  });

  it('fails closed before identity resolution for zone, future schema, and IDs', async () => {
    const identity = requestIdentity();
    const disabled = handlers({
      requestIdentity: identity,
      environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    await expect(disabled.yankRelease(request(command()), params))
      .resolves.toMatchObject({ status: 404 });
    expect(identity.withCallerLockedMutationActor).not.toHaveBeenCalled();

    const http = handlers();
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
    expect(operations.yankWorkshopPackageRelease).not.toHaveBeenCalled();
  });

  it.each([
    ['RELEASE_NOT_FOUND', 404, 'NOT_FOUND'],
    ['RELEASE_STATE_CONFLICT', 409, 'RELEASE_STATE_CONFLICT'],
    ['MUTATION_ID_CONFLICT', 409, 'MUTATION_ID_CONFLICT'],
    ['RELEASE_MODERATION_DATA_INTEGRITY_FAILED', 503, 'SERVICE_UNAVAILABLE'],
  ] as const)('maps %s without exposing release internals', async (code, status, publicCode) => {
    operations.yankWorkshopPackageRelease.mockRejectedValueOnce(
      new WorkshopReleaseModerationError(code, 'private detail'),
    );
    const response = await handlers().yankRelease(request(command()), params);
    expect(response.status).toBe(status);
    await expect(response.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: { code: publicCode },
    });
  });

  it('maps release mutation ID reuse with the release-family message', async () => {
    operations.yankWorkshopPackageRelease.mockRejectedValueOnce(
      new WorkshopReleaseModerationError('MUTATION_ID_CONFLICT', 'private detail'),
    );
    const response = await handlers().yankRelease(request(command()), params);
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
