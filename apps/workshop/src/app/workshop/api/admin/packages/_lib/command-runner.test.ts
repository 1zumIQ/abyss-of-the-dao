import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopCallerLockedRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import { yankWorkshopPackageReleaseCommandCodec } from '@daoyuan/workshop-governance/moderation/domain';
import { softDeleteWorkshopPackage, yankWorkshopPackageRelease } from './moderation-commands';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopModerationCommandRunner } from './command-runner';

type PersistenceOf<Command extends (...args: never[]) => unknown> = NonNullable<
  NonNullable<Parameters<Command>[3]>['persistence']
>;
type PackagePersistence = PersistenceOf<typeof softDeleteWorkshopPackage>;
type ReleasePersistence = PersistenceOf<typeof yankWorkshopPackageRelease>;

const ids = {
  profile: '019b1022-8a8e-7a86-96e8-3d458ac3a001',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac3a002',
  release: '019b1022-8a8e-7a86-96e8-3d458ac3a003',
  mutation: '019b1022-8a8e-7a86-96e8-3d458ac3a004',
  registryRequest: '019b1022-8a8e-7a86-96e8-3d458ac3a005',
} as const;
const transaction = Object.freeze({ name: 'transaction' }) as unknown as
  WorkshopDatabaseTransaction;
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const publisherId = `pub_v1_${'a'.repeat(32)}`;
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

function identity(
  actors: WorkshopActor[] = [moderator],
): WorkshopRequestIdentity<WorkshopDatabaseTransaction>
  & WorkshopCallerLockedRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => null),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => {
      throw new Error('Moderation must take the actor Profile lock itself');
    }),
    withCallerLockedMutationActor: vi.fn(async (_request, mutation) => {
      const actor = actors.length > 1 ? actors.shift()! : actors[0]!;
      const decision = await mutation(actor, transaction);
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

function releasePersistence(registryRequestId: string | null) {
  const persistence = {
    yankRelease: vi.fn<ReleasePersistence['yankRelease']>(),
    restoreRelease: vi.fn<ReleasePersistence['restoreRelease']>(),
  };
  persistence.yankRelease.mockResolvedValue({
    ok: true,
    registryRequestId,
    value: {
      mutationId: ids.mutation,
      changed: true,
      state: {
        packageRecordId: ids.packageRecord,
        packageId: `mod:${publisherId}.snow`,
        releaseId: ids.release,
        version: '1.0.0',
        publishedAt: '2026-08-27T00:00:00.000Z',
        availability: 'yanked',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-08-27T01:00:00.000Z',
        yankedAt: '2026-08-27T01:00:00.000Z',
        yankedByProfileId: ids.profile,
      },
    },
  });
  const yank: typeof yankWorkshopPackageRelease = (actor, scope, raw) => (
    yankWorkshopPackageRelease(actor, scope, raw, { persistence })
  );
  return yank;
}

const yankCommand = yankWorkshopPackageReleaseCommandCodec.encode({
  mutationId: ids.mutation,
  packageRecordId: ids.packageRecord,
  releaseId: ids.release,
  expectedAvailability: 'available',
  expectedAvailabilityRevision: 0,
  expectedAvailabilityUpdatedAt: '2026-08-27T00:00:00.000Z',
  reason: 'Security review',
});

describe('Workshop moderation command runner', () => {
  it('re-resolves the current mutation actor and roles for every request', async () => {
    const requestIdentity = identity([ordinary, moderator]);
    const persistence = {
      softDeletePackage: vi.fn<PackagePersistence['softDeletePackage']>(),
      restorePackage: vi.fn<PackagePersistence['restorePackage']>(),
    };
    persistence.softDeletePackage.mockResolvedValue({
      ok: true,
      registryRequestId: ids.registryRequest,
      value: {
        sourceCommandSchemaVersion: 1,
        mutationId: ids.mutation,
        state: {
          packageRecordId: ids.packageRecord,
          packageId: `mod:${publisherId}.snow`,
          availability: 'withdrawn',
          availabilityRevision: 1,
          availabilityUpdatedAt: '2026-07-19T01:00:00.000Z',
          deletedAt: '2026-07-19T01:00:00.000Z',
          deletedByProfileId: ids.profile,
          updatedAt: '2026-07-19T01:00:00.000Z',
        },
        changed: true,
      },
    });
    const deferRegistryRequest = vi.fn();
    const run = createWorkshopModerationCommandRunner(requestIdentity, deferRegistryRequest);
    const softDelete: typeof softDeleteWorkshopPackage = (actor, scope, raw) => (
      softDeleteWorkshopPackage(actor, scope, raw, { persistence })
    );
    const command = {
      schemaVersion: 1 as const,
      data: {
        mutationId: ids.mutation,
        packageRecordId: ids.packageRecord,
        expectedAvailability: 'available' as const,
        expectedAvailabilityRevision: 0,
        expectedAvailabilityUpdatedAt: '2026-07-19T00:00:00.000Z',
        reason: 'Policy violation',
      },
    };

    await expect(run(
      softDelete,
      new Request('https://daoyuan.example/workshop/api/admin/packages'),
      command,
      environment,
    )).rejects.toMatchObject({ code: 'PACKAGE_NOT_FOUND' });
    await expect(run(
      softDelete,
      new Request('https://daoyuan.example/workshop/api/admin/packages'),
      command,
      environment,
    )).resolves.toMatchObject({ changed: true });

    expect(requestIdentity.withCallerLockedMutationActor).toHaveBeenCalledTimes(2);
    expect(persistence.softDeletePackage).toHaveBeenCalledTimes(1);
    expect(persistence.softDeletePackage).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ actor: moderator }),
    );
    expect(deferRegistryRequest).toHaveBeenCalledExactlyOnceWith(
      ids.registryRequest,
    );
  });

  it('defers the committed Registry request without exposing its transport receipt', async () => {
    const deferRegistryRequest = vi.fn();
    const run = createWorkshopModerationCommandRunner(identity(), deferRegistryRequest);

    const result = await run(
      releasePersistence(ids.registryRequest),
      new Request('https://daoyuan.example/workshop/api/admin/releases'),
      yankCommand,
    );

    expect(result).toMatchObject({ mutationId: ids.mutation, changed: true });
    expect(result).not.toHaveProperty('registryRequestId');
    expect(deferRegistryRequest).toHaveBeenCalledExactlyOnceWith(
      ids.registryRequest,
    );
  });

  it('does not manufacture a Queue handoff for an exact replay', async () => {
    const deferRegistryRequest = vi.fn();
    const run = createWorkshopModerationCommandRunner(identity(), deferRegistryRequest);

    await run(
      releasePersistence(null),
      new Request('https://daoyuan.example/workshop/api/admin/releases'),
      yankCommand,
    );

    expect(deferRegistryRequest).not.toHaveBeenCalled();
  });
});
