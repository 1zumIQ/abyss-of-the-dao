import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type {
  WorkshopExistingActorOutcome,
  WorkshopExistingProfileCallback,
  WorkshopRequestIdentity,
} from '@/modules/identity/server';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopPackageReleaseReadPersistence,
} from './release-persistence';
import {
  createWorkshopPackageReleaseReadRequestService,
} from './release-request-service';
import {
  createWorkshopPackageReleaseReadService,
} from './release-service';

const ids = {
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39c01',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39c02',
} as const;
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const transaction = Object.freeze({ name: 'transaction' });
const request = new Request(
  'https://daoyuan.example/workshop/api/admin/packages/example/releases',
);
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const query = Object.freeze({ cursor: null, limit: 50 });

const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

const readModel: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    packageRecordId: ids.packageRecord,
    packageId: `mod:${publisherId}.snow`,
    packageType: 'mod',
    ownerPublisherId: publisherId,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
  },
  items: [],
  nextCursor: null,
};

function persistence():
WorkshopPackageReleaseReadPersistence<typeof transaction> {
  return {
    readPackageReleases: vi.fn(async () => readModel),
  };
}

function identity(actor: WorkshopActor | null):
WorkshopRequestIdentity<typeof transaction> {
  const withExistingActor = async <Result>(
    _request: Request,
    callback: WorkshopExistingProfileCallback<typeof transaction, Result>,
  ): Promise<WorkshopExistingActorOutcome<Result> | null> => {
    if (actor === null) return null;
    return {
      actor,
      created: false as const,
      lookupKeyRotated: false,
      result: await callback(actor, transaction),
    };
  };
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor,
    withMutationActor: vi.fn(async () => {
      throw new Error('Mutation identity must not be used for governance reads');
    }),
  };
}

describe('Workshop package release governance request service', () => {
  it('uses an existing Discord actor without provisioning a profile', async () => {
    const requestIdentity = identity(moderator);
    const adapter = persistence();
    const service = createWorkshopPackageReleaseReadRequestService(
      requestIdentity,
      createWorkshopPackageReleaseReadService(adapter),
      vi.fn(async () => true),
    );

    await expect(service.readPackageReleases(
      request,
      ids.packageRecord,
      query,
      environment,
    )).resolves.toEqual(readModel);
    expect(requestIdentity.withMutationActor).not.toHaveBeenCalled();
  });

  it('distinguishes an unauthenticated request from a session without a profile', async () => {
    const unauthenticatedSession = vi.fn(async () => false);
    const unauthenticated = createWorkshopPackageReleaseReadRequestService(
      identity(null),
      createWorkshopPackageReleaseReadService(persistence()),
      unauthenticatedSession,
    );

    await expect(unauthenticated.readPackageReleases(
      request,
      ids.packageRecord,
      query,
      environment,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(unauthenticatedSession).toHaveBeenCalledWith(request, environment);

    const verifiedSession = vi.fn(async () => true);
    const withoutProfile = createWorkshopPackageReleaseReadRequestService(
      identity(null),
      createWorkshopPackageReleaseReadService(persistence()),
      verifiedSession,
    );
    await expect(withoutProfile.readPackageReleases(
      request,
      ids.packageRecord,
      query,
      environment,
    )).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps banned-profile and capability failures in the service boundary', async () => {
    const hasVerifiedSession = vi.fn(async () => true);
    const banned = createWorkshopPackageReleaseReadRequestService(
      identity({ ...moderator, status: 'banned' }),
      createWorkshopPackageReleaseReadService(persistence()),
      hasVerifiedSession,
    );

    await expect(banned.readPackageReleases(
      request,
      ids.packageRecord,
      query,
      environment,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(hasVerifiedSession).not.toHaveBeenCalled();
  });
});
