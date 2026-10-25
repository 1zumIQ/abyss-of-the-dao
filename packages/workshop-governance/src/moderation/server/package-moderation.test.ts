import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopPackageModerationCommands } from './package-moderation';
import type { WorkshopModerationRegistryAvailability } from './registry-availability';
import type { WorkshopModerationPersistence } from './persistence';

type Persistence = WorkshopModerationPersistence<WorkshopDatabaseTransaction>;

/** Commands under test write only through the persistence each case supplies. */
const unusedRegistryAvailability = new Proxy({}, {
  get() { throw new Error('Registry availability is not part of this test'); },
}) as WorkshopModerationRegistryAvailability<WorkshopDatabaseTransaction>;
const { softDeleteWorkshopPackage } = createWorkshopPackageModerationCommands(unusedRegistryAvailability);

const adapter = {
  softDeletePackage: vi.fn<Persistence['softDeletePackage']>(),
  restorePackage: vi.fn<Persistence['restorePackage']>(),
};
const options = { persistence: adapter };

const ids = {
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39001',
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39002',
  audit: '019b1022-8a8e-7a86-96e8-3d458ac39003',
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac39004',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;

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

function currentCommand(reason = 'Policy violation') {
  return {
    schemaVersion: 1 as const,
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

const persistence: Persistence = {
  softDeletePackage: async (_transaction, record) => ({
    ok: true as const,
    registryRequestId: ids.audit,
    value: {
      sourceCommandSchemaVersion: 1 as const,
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
  }),
  restorePackage: async (_transaction, record) => ({
    ok: true as const,
    registryRequestId: ids.audit,
    value: {
      sourceCommandSchemaVersion: 1 as const,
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
  }),
};

beforeEach(() => {
  adapter.softDeletePackage.mockReset().mockImplementation(persistence.softDeletePackage);
  adapter.restorePackage.mockReset().mockImplementation(persistence.restorePackage);
});

describe('Workshop package moderation commands', () => {
  it('uses the current mutation ID as the stable audit identity', async () => {
    const clock = vi.fn(() => new Date('2026-07-19T01:00:00.000Z'));

    await expect(softDeleteWorkshopPackage(
      actor(['moderator']),
      transaction,
      currentCommand(),
      { ...options, now: clock },
    )).resolves.toMatchObject({
      mutation: {
        sourceCommandSchemaVersion: 1,
        mutationId: ids.mutation,
      },
      registryRequestId: ids.audit,
    });
    expect(adapter.softDeletePackage).toHaveBeenCalledWith(transaction, {
      actor: actor(['moderator']),
      command: currentCommand().data,
      createOccurredAt: expect.any(Function),
    });
    const record = adapter.softDeletePackage.mock.calls[0]![1];
    expect(record.createOccurredAt()).toBe('2026-07-19T01:00:00.000Z');
  });

  it.each([
    ['ordinary publisher', actor([])],
    ['banned moderator', actor(['moderator'], 'banned')],
    ['banned admin', actor(['admin'], 'banned')],
  ])('hides package existence from a %s', async (_label, deniedActor) => {
    await expect(softDeleteWorkshopPackage(
      deniedActor,
      transaction,
      currentCommand(),
      options,
    ))
      .rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    expect(adapter.softDeletePackage).not.toHaveBeenCalled();
  });

  it.each(['', ' leading', 'trailing ', 'line\rbreak']) (
    'rejects a non-canonical reason %j before persistence',
    async (reason) => {
      await expect(softDeleteWorkshopPackage(
        actor(['moderator']),
        transaction,
        currentCommand(reason),
        options,
      )).rejects.toBeDefined();
      expect(adapter.softDeletePackage).not.toHaveBeenCalled();
    },
  );

  it('fails closed for an unknown future command version', async () => {
    await expect(softDeleteWorkshopPackage(actor(['moderator']), transaction, {
      schemaVersion: 3,
      data: currentCommand().data,
    }, options)).rejects.toBeDefined();
    expect(adapter.softDeletePackage).not.toHaveBeenCalled();
  });

  it('maps mutation identity collisions to the stable domain error', async () => {
    adapter.softDeletePackage.mockResolvedValueOnce({
      ok: false,
      code: 'MUTATION_ID_CONFLICT',
    });
    await expect(softDeleteWorkshopPackage(
      actor(['moderator']),
      transaction,
      currentCommand(),
      options,
    )).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
  });
});
