import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/modules/identity/server';
import {
  restoreWorkshopPackageReleaseCommandCodec,
  yankWorkshopPackageReleaseCommandCodec,
} from '@/modules/moderation/domain';
import type {
  RegistryAvailabilityGovernanceProducer,
} from '@/modules/registry/server';
import {
  RegistryAvailabilityGovernanceError,
} from '@/modules/registry/server';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '#test/pglite-database';

import {
  createDrizzleWorkshopPackageReleaseModerationPersistence,
} from './drizzle-release-persistence';
import {
  createWorkshopPackageReleaseModerationService,
} from './release-service';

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
const packageId = 'dlc:daoyuan.snow';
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
  return createWorkshopPackageReleaseModerationService(
    createDrizzleWorkshopPackageReleaseModerationPersistence(registry),
    () => times.shift() ?? new Date('2026-07-19T06:00:00.000Z'),
  );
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
  await database.exec('set session_replication_role = replica');
  try {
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
        release_id, release_publication_id, build_id, approval_decision_id,
        submission_id, package_record_id, work_item_id, snapshot_id,
        snapshot_hash, validation_run_id, ruleset_version, ruleset_manifest_hash,
        report_hash, content_hash, package_id, version, display_name, summary,
        environment, build_plan_envelope, build_plan_hash, build_envelope,
        build_hash, build_profile_hash, authoring_snapshot_hash,
        manifest_envelope, manifest_hash, manifest_byte_length,
        signature_algorithm, signing_key_id, trust_domain, artifact_object_id,
        artifact_store_identity, artifact_pathname, artifact_url,
        artifact_download_url, artifact_etag, artifact_sha256,
        artifact_byte_length, artifact_content_type, published_at,
        availability_revision, availability_updated_at
      ) values (
        $1, $2, $3, $4, $5, $6, $7, $8, $9, $10,
        'rules-v1', $9, $9, $9, $11, '1.0.0', 'Snow', 'Snow release',
        'preview',
        '{"schemaVersion":2,"data":{"configuration":"configured"}}'::jsonb,
        $9, '{"schemaVersion":1,"data":{}}'::jsonb, $9, $9, $9,
        '{"schemaVersion":1,"payload":{},"signature":{}}'::jsonb,
        $9, 1, 'Ed25519', 'preview-key', 'preview', $12,
        'workshop-preview-blob-public', $13,
        'https://public.example/artifact',
        'https://public.example/artifact?download=1', 'etag', $9, 1,
        'application/vnd.daoyuan.dymod+zip', '2026-07-19T01:00:00Z',
        0, '2026-07-19T01:00:00Z'
      )
    `, [
      ids.release,
      ids.publication,
      ids.build,
      ids.decision,
      ids.submission,
      ids.packageRecord,
      ids.workItem,
      ids.snapshot,
      hash,
      ids.validationRun,
      packageId,
      ids.artifactObject,
      `packages/${ids.packageRecord}/releases/1.0.0/artifact.dymod`,
    ]);
  } finally {
    await database.exec('set session_replication_role = origin');
  }
});

afterEach(async () => {
  await testDatabase.close();
});

describe('Drizzle Workshop PackageRelease moderation persistence', () => {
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
    expect(yanked).toMatchObject({
      changed: true,
      state: {
        availability: 'yanked',
        availabilityRevision: 1,
        availabilityUpdatedAt: '2026-07-19T03:00:00.000Z',
      },
    });
    await expect(inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ))).resolves.toEqual(yanked);

    const restored = await inTransaction((transaction) => moderation.restoreRelease(
      moderator,
      transaction,
      restoreCommand(yanked.state.availabilityUpdatedAt),
    ));
    expect(restored.state).toMatchObject({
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

    await expect(inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ))).resolves.toEqual(yanked);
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
      restoreCommand(yanked.state.availabilityUpdatedAt),
    ));
    await expect(inTransaction((transaction) => moderation.yankRelease(
      moderator,
      transaction,
      yankCommand(),
    ))).resolves.toEqual(yanked);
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

  it('rolls back authority and audit when Registry enqueue fails', async () => {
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
