import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import {
  yankWorkshopPackageReleaseCommandCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import type { WorkshopPackageReleaseModerationPersistence } from './persistence';
import { createWorkshopReleaseModerationCommands } from './release-moderation';
import type { WorkshopModerationRegistryAvailability } from './registry-availability';

type Persistence = WorkshopPackageReleaseModerationPersistence<
  WorkshopDatabaseTransaction
>;

/** Commands under test write only through the persistence each case supplies. */
const unusedRegistryAvailability = new Proxy({}, {
  get() { throw new Error('Registry availability is not part of this test'); },
}) as WorkshopModerationRegistryAvailability<WorkshopDatabaseTransaction>;
const { yankWorkshopPackageRelease } = createWorkshopReleaseModerationCommands(unusedRegistryAvailability);

const adapter = {
  yankRelease: vi.fn<Persistence['yankRelease']>(),
  restoreRelease: vi.fn<Persistence['restoreRelease']>(),
};
const options = { persistence: adapter };

const ids = {
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac39701',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39702',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39703',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39704',
} as const;
const packageId = 'dlc:daoyuan.snow';
const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;

function actor(
  roles: WorkshopActor['roles'],
  status: WorkshopActor['status'] = 'active',
): WorkshopActor {
  return {
    profileId: ids.profile,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    roles,
    status,
  };
}

function command(reason = 'Security review') {
  return yankWorkshopPackageReleaseCommandCodec.encode({
    mutationId: ids.mutation,
    packageRecordId: ids.packageRecord,
    releaseId: ids.release,
    expectedAvailability: 'available',
    expectedAvailabilityRevision: 0,
    expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
    reason,
  });
}

beforeEach(() => {
  adapter.yankRelease.mockReset().mockResolvedValue({
    ok: true,
    registryRequestId: ids.mutation,
    value: {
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
  adapter.restoreRelease.mockReset().mockResolvedValue({
    ok: false,
    code: 'RELEASE_NOT_FOUND',
  });
});

describe('Workshop PackageRelease moderation commands', () => {
  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
  ])('decodes V1 and delegates current %j actors', async (roles) => {
    const clock = vi.fn(() => new Date('2026-07-19T01:00:00.000Z'));

    await expect(yankWorkshopPackageRelease(
      actor(roles),
      transaction,
      command(),
      { ...options, now: clock },
    ))
      .resolves.toMatchObject({
        mutation: { mutationId: ids.mutation, changed: true },
        registryRequestId: ids.mutation,
      });
    expect(adapter.yankRelease).toHaveBeenCalledWith(transaction, {
      actor: actor(roles),
      command: command().data,
      createOccurredAt: expect.any(Function),
    });
    const record = adapter.yankRelease.mock.calls[0]![1];
    expect(clock).not.toHaveBeenCalled();
    expect(record.createOccurredAt()).toBe('2026-07-19T01:00:00.000Z');
  });

  it.each([
    actor([]),
    actor(['moderator'], 'banned'),
    actor(['admin'], 'banned'),
  ])('hides release existence from actors without active capability', async (denied) => {
    await expect(yankWorkshopPackageRelease(denied, transaction, command(), options))
      .rejects.toMatchObject({ code: 'RELEASE_NOT_FOUND' });
    expect(adapter.yankRelease).not.toHaveBeenCalled();
  });

  it('fails closed for future envelopes and maps persistence conflicts', async () => {
    await expect(yankWorkshopPackageRelease(actor(['moderator']), transaction, {
      ...command(),
      schemaVersion: 2,
    }, options)).rejects.toBeDefined();
    expect(adapter.yankRelease).not.toHaveBeenCalled();

    adapter.yankRelease.mockResolvedValueOnce({
      ok: false,
      code: 'MUTATION_ID_CONFLICT',
    });
    await expect(yankWorkshopPackageRelease(
      actor(['moderator']),
      transaction,
      command(),
      options,
    )).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
  });

  it('rejects an invalid clock only when persistence observes it', async () => {
    adapter.yankRelease.mockImplementationOnce(async (_tx, record) => {
      record.createOccurredAt();
      return { ok: false, code: 'RELEASE_STATE_CONFLICT' };
    });
    await expect(yankWorkshopPackageRelease(
      actor(['moderator']),
      transaction,
      command(),
      { ...options, now: () => new Date(Number.NaN) },
    )).rejects.toMatchObject({
      code: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
    });
  });
});
