import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopExistingActorOutcome,
  WorkshopExistingProfileCallback,
} from '@daoyuan/workshop-governance/identity/server';
import type {
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';

import type {
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import { readWorkshopPackageReleases } from '@daoyuan/workshop-governance/moderation/server/release-governance';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopModerationReader } from './reader';

type ReleaseReadPersistence = NonNullable<Parameters<typeof readWorkshopPackageReleases>[4]>;

const persistence = {
  findPackageRecordId: vi.fn<ReleaseReadPersistence['findPackageRecordId']>(),
  readPackage: vi.fn<ReleaseReadPersistence['readPackage']>(),
  readPackageReleases: vi.fn<ReleaseReadPersistence['readPackageReleases']>(),
};

const ids = {
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39c01',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39c02',
} as const;
const publisherId = `pub_v1_${'b'.repeat(32)}`;
const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;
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
    title: 'Snow',
    publisher: { publisherId, displayName: 'Snow Studio', username: 'snowstudio' },
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    latestVersion: '1.0.0',
    releaseCount: 1,
    wikiEntryCount: 0,
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
    unlistedBy: null,
  },
  items: [],
  nextCursor: null,
};

function identity(actor: WorkshopActor | null):
WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  const withExistingActor = async <Result>(
    _request: Request,
    callback: WorkshopExistingProfileCallback<WorkshopDatabaseTransaction, Result>,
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

function readReleases(
  requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction>,
  hasVerifiedSession: (request: Request, environment?: unknown) => Promise<boolean>,
) {
  const read = createWorkshopModerationReader(requestIdentity, {
    authenticationRequired: 'authentication required',
    forbidden: 'forbidden',
  }, hasVerifiedSession);
  return read(request, environment, (actor, scope) => readWorkshopPackageReleases(
    actor,
    scope,
    ids.packageRecord,
    query,
    persistence,
  ));
}

beforeEach(() => {
  persistence.readPackageReleases.mockReset().mockResolvedValue(readModel);
});

describe('Workshop moderation reader', () => {
  it('uses an existing Discord actor without provisioning a profile', async () => {
    const requestIdentity = identity(moderator);

    await expect(readReleases(requestIdentity, vi.fn(async () => true)))
      .resolves.toEqual(readModel);
    expect(requestIdentity.withMutationActor).not.toHaveBeenCalled();
  });

  it('distinguishes an unauthenticated request from a session without a profile', async () => {
    const unauthenticatedSession = vi.fn(async () => false);

    await expect(readReleases(identity(null), unauthenticatedSession))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(unauthenticatedSession).toHaveBeenCalledWith(request, environment);

    await expect(readReleases(identity(null), vi.fn(async () => true)))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('keeps banned-profile and capability failures in the operation boundary', async () => {
    const hasVerifiedSession = vi.fn(async () => true);

    await expect(readReleases(
      identity({ ...moderator, status: 'banned' }),
      hasVerifiedSession,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(hasVerifiedSession).not.toHaveBeenCalled();
    expect(persistence.readPackageReleases).not.toHaveBeenCalled();
  });
});
