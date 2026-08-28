import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';

import type { WorkshopModerationPersistence } from './persistence';
import { createWorkshopModerationRequestService } from './request-service';
import { createWorkshopModerationService } from './service';

const ids = {
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39401',
  profile: '019b1022-8a8e-7a86-96e8-3d458ac39402',
  audit: '019b1022-8a8e-7a86-96e8-3d458ac39403',
  registryRequest: '019b1022-8a8e-7a86-96e8-3d458ac39404',
} as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.snow`;
const transaction = Object.freeze({ name: 'transaction' });
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });

const ordinary: WorkshopActor = {
  profileId: ids.profile,
  publisherId,
  status: 'active',
  roles: [],
};
const moderator: WorkshopActor = {
  ...ordinary,
  roles: ['moderator'],
};

describe('Workshop moderation request service', () => {
  it('re-resolves the current mutation actor and roles for every request', async () => {
    const actors = [ordinary, moderator];
    let mutationActorReads = 0;
    const identity: WorkshopRequestIdentity<typeof transaction> = {
      readActor: async () => null,
      withExistingActor: async () => null,
      async withMutationActor(_request, mutation) {
        mutationActorReads += 1;
        const actor = actors.shift()!;
        const decision = await mutation(actor, transaction);
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      },
    };
    const persistence: WorkshopModerationPersistence<typeof transaction> = {
      softDeletePackage: vi.fn(async () => ({
        ok: true as const,
        registryRequestId: ids.registryRequest,
        value: {
          sourceCommandSchemaVersion: 1 as const,
          mutationId: ids.audit,
          state: {
            packageRecordId: ids.packageRecord,
            packageId,
            availability: 'withdrawn' as const,
            availabilityRevision: 1,
            availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
            deletedAt: '2026-07-19T01:00:00.000Z',
            deletedByProfileId: ids.profile,
            updatedAt: '2026-07-19T01:00:00.000Z',
          },
          changed: true,
        },
      })),
      restorePackage: vi.fn(async () => ({
        ok: false as const,
        code: 'PACKAGE_NOT_FOUND' as const,
      })),
    };
    const moderation = createWorkshopModerationService(
      persistence,
      () => new Date('2026-07-19T01:00:00.000Z'),
    );
    const deferRegistryRequest = vi.fn();
    const requests = createWorkshopModerationRequestService(
      identity,
      moderation,
      deferRegistryRequest,
    );
    const command = {
      schemaVersion: 1 as const,
      data: {
        mutationId: ids.audit,
        packageRecordId: ids.packageRecord,
        expectedAvailability: 'available' as const,
        expectedAvailabilityRevision: 0,
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        reason: 'Policy violation',
      },
    };

    await expect(requests.softDeletePackage(
      new Request('https://daoyuan.example/workshop/api/admin/packages'),
      command,
      environment,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(requests.softDeletePackage(
      new Request('https://daoyuan.example/workshop/api/admin/packages'),
      command,
      environment,
    )).resolves.toMatchObject({ changed: true });

    expect(mutationActorReads).toBe(2);
    expect(persistence.softDeletePackage).toHaveBeenCalledTimes(1);
    expect(persistence.softDeletePackage).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ actor: moderator }),
    );
    expect(deferRegistryRequest).toHaveBeenCalledExactlyOnceWith(
      ids.registryRequest,
    );
  });
});
