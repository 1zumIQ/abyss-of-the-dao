import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  restoreWorkshopPackageReleaseCommandCodec,
  yankWorkshopPackageReleaseCommandCodec,
} from '@daoyuan/workshop-governance/moderation/domain';
import type {
  RegistryAvailabilityGovernanceProducer,
} from '@daoyuan/registry/server/publication';
import {
  RegistryAvailabilityGovernanceError,
} from '@daoyuan/registry/server/publication';
import {
  withReplicaFixtureWrites,
  createWorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import {
  createDrizzleWorkshopPackageReleaseModerationPersistence,
} from '@daoyuan/workshop-governance/moderation/server/drizzle-release-persistence';
import {
  restoreWorkshopPackageRelease,
  yankWorkshopPackageRelease,
} from './moderation-commands';

const ids = {
  moderator: '019b1022-8a8e-7a86-96e8-3d458ac39a01',
  packageRecord: '019b1022-8a8e-7a86-96e8-3d458ac39a02',
  release: '019b1022-8a8e-7a86-96e8-3d458ac39a03',
  mutationYank: '019b1022-8a8e-7a86-96e8-3d458ac39a04',
  mutationRestore: '019b1022-8a8e-7a86-96e8-3d458ac39a05',
  mutationOther: '019b1022-8a8e-7a86-96e8-3d458ac39a06',
  publication: '019b1022-8a8e-7a86-96e8-3d458ac39b01',
  build: '019b1022-8a8e-7a86-96e8-3d458ac39b02',
  decision: '019b1022-8a8e-7a86-96e8-3d458ac39b03',
  submission: '019b1022-8a8e-7a86-96e8-3d458ac39b04',
  workItem: '019b1022-8a8e-7a86-96e8-3d458ac39b05',
  snapshot: '019b1022-8a8e-7a86-96e8-3d458ac39b06',
  validationRun: '019b1022-8a8e-7a86-96e8-3d458ac39b07',
  artifactObject: '019b1022-8a8e-7a86-96e8-3d458ac39b08',
} as const;
const publisherId = `pub_v1_${'e'.repeat(32)}`;
const hash = 'a'.repeat(64);
const moderator: WorkshopActor = {
  profileId: ids.moderator,
  publisherId,
  status: 'active',
  roles: ['moderator'],
};

let testDatabase: WorkshopPGliteTestDatabase;
let database: WorkshopPGliteTestDatabase['database'];

function inTransaction<Result>(
  operation: (transaction: WorkshopDatabaseTransaction) => Promise<Result>,
): Promise<Result> {
  return testDatabase.execute((workshopDatabase) => (
    workshopDatabase.transaction(operation)
  ));
}

type PreparedKind =
  | 'package_withdrawn'
  | 'package_restored'
  | 'release_yanked'
  | 'release_restored';

function producer(kinds: PreparedKind[] = ['release_yanked']) {
  const prepareCurrentReleaseAvailability = vi.fn(async () => ({
    requestId: ids.mutationOther,
    kind: kinds.shift() ?? 'release_yanked',
    status: 'pending' as const,
  }));
  const value: RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction> = {
    lockPackageWithdrawalReservation: vi.fn(async () => {
      throw new Error('unused package reservation');
    }),
    prepareCurrentPackageAvailability: vi.fn(async () => {
      throw new Error('unused package preparation');
    }),
    prepareCurrentReleaseAvailability,
    prepareCurrentPublisherProfile: vi.fn(async () => {
      throw new Error('unused publisher preparation');
    }),
  };
  return { prepareCurrentReleaseAvailability, value };
}

function yankCommand(input: Readonly<{
  mutationId?: string;
  reason?: string;
  revision?: number;
  updatedAt?: string;
}> = {}) {
  return yankWorkshopPackageReleaseCommandCodec.encode({
    mutationId: input.mutationId ?? ids.mutationYank,
    packageRecordId: ids.packageRecord,
    releaseId: ids.release,
    expectedAvailability: 'available',
    expectedAvailabilityRevision: input.revision ?? 0,
    expectedAvailabilityUpdatedAt:
      input.updatedAt ?? '2026-07-19T01:00:00.000Z',
    reason: input.reason ?? 'Security review',
  });
}

function restoreCommand(updatedAt: string) {
  return restoreWorkshopPackageReleaseCommandCodec.encode({
    mutationId: ids.mutationRestore,
    packageRecordId: ids.packageRecord,
    releaseId: ids.release,
    expectedAvailability: 'yanked',
    expectedAvailabilityRevision: 1,
    expectedAvailabilityUpdatedAt: updatedAt,
    reason: 'Appeal accepted',
  });
}

function service(
  registry: RegistryAvailabilityGovernanceProducer<WorkshopDatabaseTransaction>,
  times: Date[] = [new Date('2026-07-19T03:00:00.000Z')],
) {
  const options = {
    persistence: createDrizzleWorkshopPackageReleaseModerationPersistence(registry),
    now: () => times.shift() ?? new Date('2026-07-19T06:00:00.000Z'),
  };
  return Object.freeze({
    yankRelease: (
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: unknown,
    ) => yankWorkshopPackageRelease(actor, transaction, command, options),
    restoreRelease: (
      actor: WorkshopActor,
      transaction: WorkshopDatabaseTransaction,
      command: unknown,
    ) => restoreWorkshopPackageRelease(actor, transaction, command, options),
  });
}

async function readAuthority() {
  const result = await database.query<{
    availability_revision: number;
    availability_updated_at: Date;
    yanked_at: Date | null;
    yanked_by_profile_id: string | null;
  }>(`
    select availability_revision, availability_updated_at, yanked_at,
      yanked_by_profile_id
    from workshop_package_releases where release_id = $1
  `, [ids.release], { rowMode: 'object' });
  return result.rows[0]!;
}

async function auditCount() {
  const result = await database.query<{ count: number }>(`
    select count(*)::int as count from workshop_package_audit_events
    where package_record_id = $1
  `, [ids.packageRecord], { rowMode: 'object' });
  return result.rows[0]!.count;
}

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
  await withReplicaFixtureWrites(database, async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, public_display_name,
        public_projection_revision, public_projection_changed_at,
        identity_snapshot_observed_at, created_at, updated_at, last_seen_at
      ) values (
        $1, $2, $3, 'moderator', 'Moderator', 'Moderator', 0,
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
        '2026-07-18T00:00:00Z', '2026-07-18T00:00:00Z',
        '2026-07-18T00:00:00Z'
      )
    `, [ids.moderator, `dsk_v1_${'e'.repeat(64)}`, publisherId]);
    await database.query(`
      insert into workshop_role_grants (
        role_grant_id, profile_id, role, grant_source, granted_by_profile_id
      ) values ('019b1022-8a8e-7a86-96e8-3d458ac39aff', $1, 'moderator', 'admin', $1)
    `, [ids.moderator]);
    await database.query(`
      insert into workshop_packages (
        package_record_id, type, slug, created_by_profile_id,
        first_published_at, deleted_at, deleted_by_profile_id,
        availability_revision, availability_updated_at, created_at, updated_at
      ) values (
        $1, 'dlc', 'snow', $2, '2026-07-19T00:00:00Z',
        '2026-07-19T02:00:00Z', $2, 1, '2026-07-19T02:00:00Z',
        '2026-07-18T00:00:00Z', '2026-07-19T02:00:00Z'
      )
    `, [ids.packageRecord, ids.moderator]);
    await database.query(`
      insert into workshop_package_releases (
        release_id, release_publication_id, build_id, package_record_id,
        content_hash, version, display_name, summary, tags, environment,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        published_at,
        availability_revision, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, '1.0.0', 'Snow', 'Snow release',
        array[]::text[], 'preview',
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $5, 1, 'Ed25519', 'preview-key', 'preview', $6,
        '2026-07-19T01:00:00Z',
        0, '2026-07-19T01:00:00Z'
      )
    `, [
      ids.release,
      ids.publication,
      ids.build,
      ids.packageRecord,
      hash,
      ids.artifactObject,
    ]);
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop PackageRelease moderation persistence', () => {
  it('preserves persisted release state schema failures through the command owner', async () => {
    await withReplicaFixtureWrites(database, () => database.query(`
      update workshop_package_releases set availability_updated_at = '10000-01-01T00:00:00Z'
      where release_id = $1
    `, [ids.release]));
    await expect(inTransaction((transaction) => service(producer().value).yankRelease(
      moderator, transaction, yankCommand(),
    ))).rejects.toMatchObject({
      code: 'RELEASE_MODERATION_DATA_INTEGRITY_FAILED',
      cause: {
        name: 'ZodError', issues: expect.any(Array),
        packageRecordId: ids.packageRecord, releaseId: ids.release,
      },
    });
    expect((await readAuthority()).yanked_at).toBeNull();
    expect(await auditCount()).toBe(0);
  });

  it('rechecks a moderator banned after identity resolved them, under the actor lock', async () => {
    await database.query(`
      update workshop_publisher_profiles set status = 'banned' where profile_id = $1
    `, [ids.moderator]);

    await expect(inTransaction((transaction) => service(producer().value).yankRelease(
      moderator, transaction, yankCommand(),
    ))).rejects.toMatchObject({ code: 'RELEASE_NOT_FOUND' });

    expect((await readAuthority()).yanked_at).toBeNull();
    expect(await auditCount()).toBe(0);
  });

  it('yanks and restores inside a withdrawn package with atomic audit and producer calls', async () => {
    const registry = producer([
      'release_yanked',
      'release_restored',
    ]);
    const moderation = service(registry.value, [
      new Date('2026-07-19T03:00:00.000Z'),
      new Date('2026-07-19T04:00:00.000Z'),
    ]);
    const yanked = await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    expect(yanked.mutation).toMatchObject({
      changed: true,
      state: {
        availability: 'yanked',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T03:00:00.000Z',
      },
    });
    const repeatedYank = await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    expect(repeatedYank.mutation).toEqual(yanked.mutation);
    expect(repeatedYank.registryRequestId).toBeNull();

    const restored = await inTransaction((transaction) => moderation.restoreRelease(
      moderator,
      transaction,
      restoreCommand(yanked.mutation.state.availabilityUpdatedAt),
    ));
    expect(restored.mutation.state).toMatchObject({
      availability: 'available',
      availabilityRevision: 2,
      availabilityUpdatedAt: '2026-07-19T04:00:00.000Z',
      yankedAt: null,
      yankedByProfileId: null,
    });
    expect(registry.prepareCurrentReleaseAvailability).toHaveBeenCalledTimes(2);
    expect(await auditCount()).toBe(2);
  });

  it('replays the audited outcome without consulting a permanently failed Registry request', async () => {
    const registry = producer(['release_yanked']);
    const moderation = service(registry.value);
    const yanked = await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    registry.prepareCurrentReleaseAvailability.mockRejectedValue(
      new RegistryAvailabilityGovernanceError('request_failed_permanently'),
    );

    const replayedYank = await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    expect(replayedYank.mutation).toEqual(yanked.mutation);
    expect(replayedYank.registryRequestId).toBeNull();
    expect(registry.prepareCurrentReleaseAvailability).toHaveBeenCalledTimes(1);
    expect(await auditCount()).toBe(1);
  });

  it('returns the original exact outcome after an ABA cycle without re-enqueueing history', async () => {
    const registry = producer(['release_yanked', 'release_restored']);
    const moderation = service(registry.value, [
      new Date('2026-07-19T03:00:00.000Z'),
      new Date('2026-07-19T04:00:00.000Z'),
    ]);
    const yanked = await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    await inTransaction((transaction) => moderation.restoreRelease(
      moderator,
      transaction,
      restoreCommand(yanked.mutation.state.availabilityUpdatedAt),
    ));
    const replayedAfterAba = await inTransaction((transaction) => (
      moderation.yankRelease(moderator, transaction, yankCommand())
    ));
    expect(replayedAfterAba.mutation).toEqual(yanked.mutation);
    expect(replayedAfterAba.registryRequestId).toBeNull();
    expect(registry.prepareCurrentReleaseAvailability).toHaveBeenCalledTimes(2);
    expect(await readAuthority()).toMatchObject({
      availability_revision: 2,
      yanked_at: null,
      yanked_by_profile_id: null,
    });
  });

  it('rejects mutation identity reuse and stale CAS tokens', async () => {
    const registry = producer(['release_yanked']);
    const moderation = service(registry.value);
    await inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ));
    await expect(inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand({ reason: 'Different reason' }),
    ))).rejects.toMatchObject({ code: 'MUTATION_ID_CONFLICT' });
    await expect(inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand({ mutationId: ids.mutationOther }),
    ))).rejects.toMatchObject({ code: 'RELEASE_STATE_CONFLICT' });
    expect(await auditCount()).toBe(1);
  });

  it('rolls back authority and audit when Registry request preparation fails', async () => {
    const registry = producer();
    registry.prepareCurrentReleaseAvailability.mockRejectedValueOnce(
      new Error('Registry unavailable'),
    );
    await expect(inTransaction((transaction) => service(registry.value).yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ))).rejects.toThrow('Registry unavailable');
    expect(await readAuthority()).toMatchObject({
      availability_revision: 0,
      yanked_at: null,
      yanked_by_profile_id: null,
    });
    expect(await auditCount()).toBe(0);
  });
});
