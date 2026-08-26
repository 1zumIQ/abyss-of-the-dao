import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import {
  yankWorkshopPackageReleaseCommandCodec,
} from '@/modules/moderation/domain';

import type {
  WorkshopPackageReleaseModerationPersistence,
} from './release-persistence';
import {
  createWorkshopPackageReleaseModerationService,
} from './release-service';

const ids = {
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac39701',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39702',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39703',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39704',
} as const;
const packageId = 'dlc:daoyuan.snow';
const transaction = Object.freeze({ name: 'transaction' });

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

function persistence(): WorkshopPackageReleaseModerationPersistence<
  typeof transaction
> {
  return {
    yankRelease: vi.fn(async () => ({
      ok: true as const,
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
          availability: 'yanked' as const,
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          yankedAt: '2026-07-19T01:00:00.000Z',
          yankedByProfileId: ids.profile,
        },
      },
    })),
    restoreRelease: vi.fn(async () => ({
      ok: false as const,
      code: 'RELEASE_NOT_FOUND' as const,
    })),
  };
}

describe('Workshop PackageRelease moderation service', () => {
  it.each<readonly [WorkshopActor['roles']]>([
    [['moderator']],
    [['admin']],
  ])('decodes V1 and delegates current %j actors', async (roles) => {
    const adapter = persistence();
    const clock = vi.fn(() => new Date('2026-07-19T01:00:00.000Z'));
    const service = createWorkshopPackageReleaseModerationService(adapter, clock);

    await expect(service.yankRelease(actor(roles), transaction, command()))
      .resolves.toMatchObject({
        mutation: { mutationId: ids.mutation, changed: true },
        registryRequestId: ids.mutation,
      });
    expect(adapter.yankRelease).toHaveBeenCalledWith(transaction, {
      actor: actor(roles),
      command: command().data,
      createOccurredAt: expect.any(Function),
    });
    const record = vi.mocked(adapter.yankRelease).mock.calls[0]![1];
    expect(clock).not.toHaveBeenCalled();
    expect(record.createOccurredAt()).toBe('2026-07-19T01:00:00.000Z');
  });

  it.each([
    actor([]),
    actor(['moderator'], 'banned'),
    actor(['admin'], 'banned'),
  ])('hides release existence from actors without active capability', async (denied) => {
    const adapter = persistence();
    const service = createWorkshopPackageReleaseModerationService(adapter);
    await expect(service.yankRelease(denied, transaction, command()))
      .rejects.toMatchObject({ code: 'RELEASE_NOT_FOUND' });
    expect(adapter.yankRelease).not.toHaveBeenCalled();
  });

  it('fails closed for future envelopes and maps persistence conflicts', async () => {
    const adapter = persistence();
    const service = createWorkshopPackageReleaseModerationService(adapter);
    await expect(service.yankRelease(actor(['moderator']), transaction, {
      ...command(),
      schemaVersion: 2,
    })).rejects.toBeDefined();
    expect(adapter.yankRelease).not.toHaveBeenCalled();

    vi.mocked(adapter.yankRelease).mockResolvedValueOnce({
      ok: false,
      code: 'MUTATION_ID_CONFLICT',
    });
    await expect(service.yankRelease(actor(['moderator']), transaction, command()))
      .rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
  });

  it('rejects an invalid clock only when persistence observes it', async () => {
    const adapter = persistence();
    vi.mocked(adapter.yankRelease).mockImplementationOnce(async (_tx, record) => {
      record.createOccurredAt();
      return { ok: false, code: 'RELEASE_STATE_CONFLICT' };
    });
    const service = createWorkshopPackageReleaseModerationService(
      adapter,
      () => new Date(Number.NaN),
    );
    await expect(service.yankRelease(actor(['moderator']), transaction, command()))
      .rejects.toMatchObject({
        code: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
      });
  });
});
