import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';

import type {
  ListWorkshopPackageReleaseGovernanceQueryV1,
  WorkshopPackageReleaseGovernanceReadModelV1,
} from '@/modules/moderation/domain';
import type {
  WorkshopPackageReleaseReadPersistence,
} from './release-persistence';
import {
  createWorkshopPackageReleaseReadService,
} from './release-service';

const ids = {
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39b01',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39b02',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39b03',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const transaction = Object.freeze({ name: 'transaction' });

const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

const readModel: WorkshopPackageReleaseGovernanceReadModelV1 = {
  package: {
    packageRecordId: ids.packageRecord,
    packageId,
    packageType: 'mod',
    ownerPublisherId: publisherId,
    firstPublishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'withdrawn',
    availabilityRevision: 1,
    availabilityUpdatedAt: '2026-07-20T00:00:00.000Z',
  },
  items: [{
    releaseId: ids.release,
    version: '1.0.0',
    publishedAt: '2026-07-19T00:00:00.000Z',
    availability: 'available',
    availabilityRevision: 0,
    availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
    yankedAt: null,
  }],
  nextCursor: null,
};

function persistence(
  result: WorkshopPackageReleaseGovernanceReadModelV1 | null = readModel,
): WorkshopPackageReleaseReadPersistence<typeof transaction> {
  return {
    readPackageReleases: vi.fn(async () => result),
  };
}

describe('Workshop package release governance service', () => {
  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
    [['moderator', 'admin']],
  ])('allows current roles %j to read exact releases', async (roles) => {
    const adapter = persistence();
    const service = createWorkshopPackageReleaseReadService(adapter);

    await expect(service.readPackageReleases(
      { ...moderator, roles },
      transaction,
      ids.packageRecord,
      {},
    )).resolves.toEqual(readModel);
    expect(adapter.readPackageReleases).toHaveBeenCalledWith(
      transaction,
      ids.packageRecord,
      {
        cursor: null,
        limit: 50,
      } satisfies ListWorkshopPackageReleaseGovernanceQueryV1,
    );
  });

  it('preserves a missing published package as a distinct null result', async () => {
    const adapter = persistence(null);
    const service = createWorkshopPackageReleaseReadService(adapter);

    await expect(service.readPackageReleases(
      moderator,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
    )).resolves.toBeNull();
  });

  it.each([
    ['ordinary publisher', { ...moderator, roles: [] }],
    ['banned moderator', { ...moderator, status: 'banned' as const }],
  ])('does not expose release governance data to a %s', async (_label, actor) => {
    const adapter = persistence();
    const service = createWorkshopPackageReleaseReadService(adapter);

    await expect(service.readPackageReleases(
      actor,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
    )).rejects.toMatchObject({
      code: actor.status === 'banned' ? 'PROFILE_BANNED' : 'FORBIDDEN',
    });
    expect(adapter.readPackageReleases).not.toHaveBeenCalled();
  });

  it.each([
    ['identity', 'not-a-package-record-id', { cursor: null, limit: 50 }],
    ['pagination', ids.packageRecord, { cursor: null, limit: 51 }],
  ] as const)('rejects invalid %s before persistence', async (_label, packageRecordId, query) => {
    const adapter = persistence();
    const service = createWorkshopPackageReleaseReadService(adapter);

    await expect(service.readPackageReleases(
      moderator,
      transaction,
      packageRecordId,
      query,
    )).rejects.toMatchObject({ name: 'ZodError' });
    expect(adapter.readPackageReleases).not.toHaveBeenCalled();
  });

  it('fails closed when persistence returns an invalid availability projection', async () => {
    const adapter = persistence({
      ...readModel,
      items: [{
        ...readModel.items[0]!,
        availability: 'yanked',
        yankedAt: null,
      }],
    });
    const service = createWorkshopPackageReleaseReadService(adapter);

    await expect(service.readPackageReleases(
      moderator,
      transaction,
      ids.packageRecord,
      { cursor: null, limit: 50 },
    )).rejects.toMatchObject({ name: 'ZodError' });
  });
});
