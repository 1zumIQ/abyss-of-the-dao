import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { listWorkshopPublishedPackages } from './package-governance';
import type { WorkshopPackageGovernancePersistence } from './persistence';

const adapter = {
  listPublishedPackages: vi.fn<
    WorkshopPackageGovernancePersistence<WorkshopDatabaseTransaction>['listPublishedPackages']
  >(),
};

const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;
const profileId = '019b1022-8a8e-7a86-96e8-3d458ac39a01';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39a02';

function actor(
  roles: WorkshopActor['roles'],
  status: WorkshopActor['status'] = 'active',
): WorkshopActor {
  return { profileId, publisherId, roles, status };
}

const query: ListWorkshopPackageGovernanceQueryV1 = {
  packageType: 'all',
  deletion: 'all',
  cursor: null,
  limit: 50,
};

beforeEach(() => {
  adapter.listPublishedPackages.mockReset().mockResolvedValue({
    items: [{
      packageRecordId,
      packageId: 'dlc:daoyuan.snow',
      packageType: 'dlc',
      ownerPublisherId: null,
      firstPublishedAt: '2026-07-19T00:00:00.000Z',
      availability: 'available',
      availabilityRevision: 0,
      availabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      deletedAt: null,
      updatedAt: '2026-07-19T00:00:00.000Z',
      latestRelease: {
        version: '1.0.0',
        publishedAt: '2026-07-19T00:00:00.000Z',
      },
      releaseCount: 1,
    }],
    nextCursor: null,
  });
});

describe('Workshop package governance reads', () => {
  it('does not broaden moderator access to publisher or role governance', () => {
    expect(hasWorkshopCapability(actor(['moderator']), 'moderate_packages')).toBe(true);
    expect(hasWorkshopCapability(actor(['moderator']), 'manage_roles')).toBe(false);
  });

  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
    [['moderator', 'admin']],
  ])('allows current roles %j to list MOD and ownerless DLC governance rows', async (roles) => {
    await expect(listWorkshopPublishedPackages(actor(roles), transaction, query, adapter))
      .resolves.toMatchObject({
        items: [{ packageType: 'dlc', ownerPublisherId: null }],
      });
    expect(adapter.listPublishedPackages).toHaveBeenCalledWith(transaction, query);
  });

  it.each([
    ['ordinary publisher', actor([])],
    ['banned moderator', actor(['moderator'], 'banned')],
    ['banned admin', actor(['admin'], 'banned')],
  ])('does not expose governance data to a %s', async (_label, deniedActor) => {
    await expect(listWorkshopPublishedPackages(deniedActor, transaction, query, adapter))
      .rejects.toMatchObject({
        code: deniedActor.status === 'banned' ? 'PROFILE_BANNED' : 'FORBIDDEN',
      });
    expect(adapter.listPublishedPackages).not.toHaveBeenCalled();
  });
});
