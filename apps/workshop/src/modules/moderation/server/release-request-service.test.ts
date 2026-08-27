import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import { yankWorkshopPackageReleaseCommandCodec } from '@/modules/moderation/domain';

import {
  createWorkshopPackageReleaseModerationRequestService,
} from './release-request-service';
import type {
  WorkshopPackageReleaseModerationService,
} from './release-service';

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac3a001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac3a002',
  release: '019b1022-8a8e-7a86-96e8-3d458ac3a003',
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac3a004',
  registryRequest: '019b1022-8a8e-7a86-96e8-3d458ac3a005',
} as const;
const transaction = Object.freeze({ name: 'transaction' });
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId: ids.profile,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};
const command = yankWorkshopPackageReleaseCommandCodec.encode({
  mutationId: ids.mutation,
  packageRecordId: ids.packageRecord,
  releaseId: ids.release,
  expectedAvailability: 'available',
  expectedAvailabilityRevision: 0,
  expectedAvailabilityUpdatedAt: '2026-08-27T00:00:00.000Z',
  reason: 'Security review',
});

function identity(): WorkshopRequestIdentity<typeof transaction> {
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async (_request, operation) => {
      const decision = await operation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    }),
  };
}

function moderation(
  registryRequestId: string | null,
): WorkshopPackageReleaseModerationService<typeof transaction> {
  return {
    yankRelease: vi.fn(async () => ({
      mutation: {
        mutationId: ids.mutation,
        changed: true,
        state: {
          packageRecordId: ids.packageRecord,
          packageId: `mod:${publisherId}.snow`,
          releaseId: ids.release,
          version: '1.0.0',
          publishedAt: '2026-08-27T00:00:00.000Z',
          availability: 'yanked' as const,
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-08-27T01:00:00.000Z',
          yankedAt: '2026-08-27T01:00:00.000Z',
          yankedByProfileId: ids.profile,
        },
      },
      registryRequestId,
    })),
    restoreRelease: vi.fn(async () => {
      throw new Error('not used');
    }),
  };
}

describe('Workshop release moderation request service', () => {
  it('defers the committed Registry request without exposing its transport receipt', async () => {
    const deferRegistryRequest = vi.fn();
    const service = createWorkshopPackageReleaseModerationRequestService(
      identity(),
      moderation(ids.registryRequest),
      deferRegistryRequest,
    );

    const result = await service.yankRelease(
      new Request('https://daoyuan.example/workshop/api/admin/releases'),
      command,
    );

    expect(result).toMatchObject({ mutationId: ids.mutation, changed: true });
    expect(result).not.toHaveProperty('registryRequestId');
    expect(deferRegistryRequest).toHaveBeenCalledExactlyOnceWith(
      ids.registryRequest,
    );
  });

  it('does not manufacture a Queue handoff for an exact replay', async () => {
    const deferRegistryRequest = vi.fn();
    const service = createWorkshopPackageReleaseModerationRequestService(
      identity(),
      moderation(null),
      deferRegistryRequest,
    );

    await service.yankRelease(
      new Request('https://daoyuan.example/workshop/api/admin/releases'),
      command,
    );

    expect(deferRegistryRequest).not.toHaveBeenCalled();
  });
});
