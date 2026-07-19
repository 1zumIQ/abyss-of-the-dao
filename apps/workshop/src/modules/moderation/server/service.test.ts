import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';

import type { WorkshopModerationPersistence } from './persistence';
import { createWorkshopModerationService } from './service';

const ids = {
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39001',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39002',
  audit: '019b1022-8a8e-7a86-96e8-3d458ac39003',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const transaction = Object.freeze({ name: 'transaction' });

function actor(
  roles: WorkshopActor['roles'],
  status: WorkshopActor['status'] = 'active',
): WorkshopActor {
  return {
    profileId: ids.moderator,
    publisherId,
    status,
    roles,
  };
}

function command(reason = 'Policy violation') {
  return {
    schemaVersion: 1 as const,
    data: {
      packageRecordId: ids.packageRecord,
      expectedDeletedAt: null,
      expectedUpdatedAt: '2026-07-19T00:00:00.000Z',
      reason,
    },
  };
}

function persistence(): WorkshopModerationPersistence<typeof transaction> {
  return {
    softDeletePackage: jest.fn(async () => ({
      ok: true as const,
      value: {
        value: {
          packageRecordId: ids.packageRecord,
          packageId,
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
          updatedAt: '2026-07-19T01:00:00.000Z',
        },
        changed: true,
      },
    })),
    restorePackage: jest.fn(async () => ({
      ok: true as const,
      value: {
        value: {
          packageRecordId: ids.packageRecord,
          packageId,
          deletedAt: null,
          deletedByProfileId: null,
          updatedAt: '2026-07-19T02:00:00.000Z',
        },
        changed: true,
      },
    })),
  };
}

describe('Workshop moderation service', () => {
  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
    [['moderator', 'admin']],
  ])('allows current roles %j to moderate packages', async (roles) => {
    const adapter = persistence();
    const service = createWorkshopModerationService(
      adapter,
      () => ids.audit,
      () => new Date('2026-07-19T01:00:00.000Z'),
    );

    await expect(service.softDeletePackage(actor(roles), transaction, command()))
      .resolves.toMatchObject({ changed: true });
    expect(adapter.softDeletePackage).toHaveBeenCalledWith(transaction, {
      actor: actor(roles),
      command: command(),
      auditEventId: ids.audit,
      occurredAt: '2026-07-19T01:00:00.000Z',
    });
  });

  it.each([
    ['ordinary publisher', actor([])],
    ['banned moderator', actor(['moderator'], 'banned')],
    ['banned admin', actor(['admin'], 'banned')],
  ])('hides package existence from a %s', async (_label, deniedActor) => {
    const adapter = persistence();
    const service = createWorkshopModerationService(adapter);

    await expect(service.softDeletePackage(deniedActor, transaction, command()))
      .rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    expect(adapter.softDeletePackage).not.toHaveBeenCalled();
  });

  it.each(['', ' leading', 'trailing ', 'line\rbreak']) (
    'rejects a non-canonical reason %j before persistence',
    async (reason) => {
      const adapter = persistence();
      const service = createWorkshopModerationService(adapter);
      await expect(service.softDeletePackage(
        actor(['moderator']),
        transaction,
        command(reason),
      )).rejects.toBeDefined();
      expect(adapter.softDeletePackage).not.toHaveBeenCalled();
    },
  );

  it('fails closed for an unknown future command version', async () => {
    const adapter = persistence();
    const service = createWorkshopModerationService(adapter);
    await expect(service.softDeletePackage(actor(['moderator']), transaction, {
      schemaVersion: 2,
      data: command().data,
    })).rejects.toBeDefined();
    expect(adapter.softDeletePackage).not.toHaveBeenCalled();
  });
});
