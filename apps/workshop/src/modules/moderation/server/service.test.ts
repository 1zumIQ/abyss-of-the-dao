import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';

import type { WorkshopModerationPersistence } from './persistence';
import { createWorkshopModerationService } from './service';

const ids = {
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39001',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39002',
  audit: '019b1022-8a8e-7a86-96e8-3d458ac39003',
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac39004',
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

function legacyCommand(reason = 'Policy violation') {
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

function currentCommand(reason = 'Policy violation') {
  return {
    schemaVersion: 2 as const,
    data: {
      mutationId: ids.mutation,
      packageRecordId: ids.packageRecord,
      expectedAvailability: 'available' as const,
      expectedAvailabilityRevision: 0,
      expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
      reason,
    },
  };
}

function persistence(): WorkshopModerationPersistence<typeof transaction> {
  return {
    softDeletePackage: vi.fn(async (_transaction, record) => ({
      ok: true as const,
      value: {
        sourceCommandSchemaVersion: record.command.sourceCommandSchemaVersion,
        mutationId: record.command.mutationId,
        state: {
          packageRecordId: ids.packageRecord,
          packageId,
          availability: 'withdrawn' as const,
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.moderator,
          updatedAt: '2026-07-19T01:00:00.000Z',
        },
        changed: true,
      },
    })),
    restorePackage: vi.fn(async (_transaction, record) => ({
      ok: true as const,
      value: {
        sourceCommandSchemaVersion: record.command.sourceCommandSchemaVersion,
        mutationId: record.command.mutationId,
        state: {
          packageRecordId: ids.packageRecord,
          packageId,
          availability: 'available' as const,
          availabilityRevision: 2,
          availabilityUpdatedAt: '2026-07-19T02:00:00.000Z',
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
  ])('migrates V1 commands for current roles %j without inventing a mutation ID', async (roles) => {
    const adapter = persistence();
    const clock = vi.fn(() => new Date('2026-07-19T01:00:00.000Z'));
    const service = createWorkshopModerationService(
      adapter,
      () => ids.audit,
      clock,
    );

    await expect(service.softDeletePackage(actor(roles), transaction, legacyCommand()))
      .resolves.toMatchObject({
        sourceCommandSchemaVersion: 1,
        mutationId: null,
        changed: true,
      });
    expect(adapter.softDeletePackage).toHaveBeenCalledWith(transaction, {
      actor: actor(roles),
      command: {
        sourceCommandSchemaVersion: 1,
        mutationId: null,
        ...legacyCommand().data,
      },
      auditEventId: ids.audit,
      createOccurredAt: expect.any(Function),
    });
    const record = vi.mocked(adapter.softDeletePackage).mock.calls[0]![1];
    expect(clock).not.toHaveBeenCalled();
    expect(record.createOccurredAt()).toBe('2026-07-19T01:00:00.000Z');
  });

  it('uses the V2 mutation ID as the stable audit identity', async () => {
    const adapter = persistence();
    const generateId = vi.fn(() => ids.audit);
    const service = createWorkshopModerationService(adapter, generateId);

    await expect(service.softDeletePackage(
      actor(['moderator']),
      transaction,
      currentCommand(),
    )).resolves.toMatchObject({
      sourceCommandSchemaVersion: 2,
      mutationId: ids.mutation,
    });
    expect(adapter.softDeletePackage).toHaveBeenCalledWith(transaction, {
      actor: actor(['moderator']),
      command: {
        sourceCommandSchemaVersion: 2,
        ...currentCommand().data,
      },
      auditEventId: ids.mutation,
      createOccurredAt: expect.any(Function),
    });
    expect(generateId).not.toHaveBeenCalled();
  });

  it.each([
    ['ordinary publisher', actor([])],
    ['banned moderator', actor(['moderator'], 'banned')],
    ['banned admin', actor(['admin'], 'banned')],
  ])('hides package existence from a %s', async (_label, deniedActor) => {
    const adapter = persistence();
    const service = createWorkshopModerationService(adapter);

    await expect(service.softDeletePackage(deniedActor, transaction, currentCommand()))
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
        currentCommand(reason),
      )).rejects.toBeDefined();
      expect(adapter.softDeletePackage).not.toHaveBeenCalled();
    },
  );

  it('fails closed for an unknown future command version', async () => {
    const adapter = persistence();
    const service = createWorkshopModerationService(adapter);
    await expect(service.softDeletePackage(actor(['moderator']), transaction, {
      schemaVersion: 3,
      data: currentCommand().data,
    })).rejects.toBeDefined();
    expect(adapter.softDeletePackage).not.toHaveBeenCalled();
  });

  it('maps mutation identity collisions to the stable domain error', async () => {
    const adapter = persistence();
    vi.mocked(adapter.softDeletePackage).mockResolvedValueOnce({
      ok: false,
      code: 'MUTATION_ID_CONFLICT',
    });
    const service = createWorkshopModerationService(adapter);
    await expect(service.softDeletePackage(
      actor(['moderator']),
      transaction,
      currentCommand(),
    )).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
  });
});
