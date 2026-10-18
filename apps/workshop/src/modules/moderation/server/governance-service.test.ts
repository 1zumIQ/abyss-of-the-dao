import { describe, expect, it, vi } from 'vitest';

import {
  hasWorkshopCapability,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type {
  ListWorkshopPackageGovernanceQueryV1,
} from '@/modules/moderation/domain';

import type { WorkshopPackageGovernancePersistence } from './governance-persistence';
import { createWorkshopPackageGovernanceService } from './governance-service';

const transaction = Object.freeze({ name: 'transaction' });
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

function persistence(): WorkshopPackageGovernancePersistence<typeof transaction> {
  return {
    listPublishedPackages: vi.fn(async () => ({
      items: [{
        packageRecordId,
        packageId: 'dlc:daoyuan.snow',
        packageType: 'dlc' as const,
        ownerPublisherId: null,
        firstPublishedAt: '2026-07-19T00:00:00.000Z',
        availability: 'available' as const,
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
    })),
  };
}

describe('Workshop package governance service', () => {
  it('does not broaden moderator access to publisher or role governance', () => {
    expect(hasWorkshopCapability(actor(['moderator']), 'moderate_packages')).toBe(true);
    expect(hasWorkshopCapability(actor(['moderator']), 'manage_roles')).toBe(false);
  });

  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
    [['moderator', 'admin']],
  ])('allows current roles %j to list MOD and ownerless DLC governance rows', async (roles) => {
    const adapter = persistence();
    const service = createWorkshopPackageGovernanceService(adapter);
    await expect(service.listPublishedPackages(actor(roles), transaction, query))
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
    const adapter = persistence();
    const service = createWorkshopPackageGovernanceService(adapter);
    await expect(service.listPublishedPackages(deniedActor, transaction, query))
      .rejects.toMatchObject({
        code: deniedActor.status === 'banned' ? 'PROFILE_BANNED' : 'FORBIDDEN',
      });
    expect(adapter.listPublishedPackages).not.toHaveBeenCalled();
  });
});
