import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const availabilityMigrationName =
  '20260721025859_workshop_package_availability.sql';
const profileId = '01890d57-02d8-7cc1-98a1-123456789d00';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789d01';
const baselinePackageRecordId = '01890d57-02d8-7cc1-98a1-123456789d02';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const packageId = `mod:${publisherId}.history`;
const createdAt = '2026-07-20T00:00:00.000Z';

type AvailabilityState = {
  deletedAt: string | null;
  deletedByProfileId: string | null;
};

async function applyMigration(database: PGlite, migrationName: string): Promise<void> {
  const migration = await readFile(resolve(migrationDirectory, migrationName), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim().length > 0) await database.exec(statement);
  }
}

async function createPreAvailabilityDatabase(): Promise<PGlite> {
  const database = new PGlite();
  const migrationNames = (await readdir(migrationDirectory))
    .filter((name) => name.endsWith('.sql') && name < availabilityMigrationName)
    .sort();
  for (const migrationName of migrationNames) {
    await applyMigration(database, migrationName);
  }
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name
    ) values ($1, $2, $3, 'snow', 'Snow')
  `, [profileId, `dsk_v1_${'b'.repeat(64)}`, publisherId]);
  return database;
}

async function applyAvailabilityMigrationAtomically(database: PGlite): Promise<void> {
  await database.exec('begin');
  try {
    await applyMigration(database, availabilityMigrationName);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

function moderationEnvelope(input: {
  action: 'soft_delete' | 'restore';
  actorProfileId?: string;
  after: AvailabilityState;
  before: AvailabilityState;
  packageId?: string;
  packageRecordId?: string;
  schemaVersion?: number;
}): unknown {
  return {
    schemaVersion: input.schemaVersion ?? 1,
    data: {
      action: input.action,
      actor: { profileId: input.actorProfileId ?? profileId },
      target: {
        packageRecordId: input.packageRecordId ?? packageRecordId,
        packageId: input.packageId ?? packageId,
      },
      before: input.before,
      after: input.after,
      reason: input.action === 'soft_delete' ? 'Policy violation' : 'Appeal accepted',
    },
  };
}

async function insertPackage(database: PGlite, input: {
  id?: string;
  slug?: string;
  firstPublishedAt?: string | null;
  packageCreatedAt?: string;
} = {}): Promise<void> {
  const packageCreatedAt = input.packageCreatedAt ?? createdAt;
  await database.query(`
    insert into workshop_packages (
      package_record_id, type, slug, owner_profile_id, publisher_id,
      created_by_profile_id, first_published_at, created_at, updated_at
    ) values ($1, 'mod', $2, $3, $4, $3, $5, $6, $6)
  `, [
    input.id ?? packageRecordId,
    input.slug ?? 'history',
    profileId,
    publisherId,
    input.firstPublishedAt === undefined
      ? '2026-07-20T00:01:00.000Z'
      : input.firstPublishedAt,
    packageCreatedAt,
  ]);
}

async function insertAvailabilityAudit(database: PGlite, input: {
  eventId: string;
  eventType: 'package_soft_deleted' | 'package_restored';
  occurredAt: string;
  envelope: unknown;
}): Promise<void> {
  await database.query(`
    insert into workshop_package_audit_events (
      event_id, package_record_id, event_type, actor_profile_id,
      details_envelope, occurred_at
    ) values ($1, $2, $3, $4, $5::jsonb, $6)
  `, [
    input.eventId,
    packageRecordId,
    input.eventType,
    profileId,
    JSON.stringify(input.envelope),
    input.occurredAt,
  ]);
}

describe('Workshop package availability migration', () => {
  it('reconstructs the exact authority epoch and enforces guarded transitions', async () => {
    const database = await createPreAvailabilityDatabase();
    const deleteOne = '2026-07-20T01:00:00.000Z';
    const restoreOne = '2026-07-20T02:00:00.000Z';
    const deleteTwo = '2026-07-20T03:00:00.000Z';
    const restoreTwo = '2026-07-20T04:00:00.000Z';
    const active: AvailabilityState = {
      deletedAt: null,
      deletedByProfileId: null,
    };
    const firstDeletion: AvailabilityState = {
      deletedAt: deleteOne,
      deletedByProfileId: profileId,
    };
    const secondDeletion: AvailabilityState = {
      deletedAt: deleteTwo,
      deletedByProfileId: profileId,
    };

    try {
      await insertPackage(database);
      await insertPackage(database, {
        id: baselinePackageRecordId,
        slug: 'baseline',
        firstPublishedAt: null,
        packageCreatedAt: '2026-07-20T00:05:00.000Z',
      });
      await insertAvailabilityAudit(database, {
        eventId: '01890d57-02d8-7cc1-98a1-123456789d11',
        eventType: 'package_soft_deleted',
        occurredAt: deleteOne,
        envelope: moderationEnvelope({
          action: 'soft_delete',
          before: active,
          after: firstDeletion,
        }),
      });
      await insertAvailabilityAudit(database, {
        eventId: '01890d57-02d8-7cc1-98a1-123456789d12',
        eventType: 'package_restored',
        occurredAt: restoreOne,
        envelope: moderationEnvelope({
          action: 'restore',
          before: firstDeletion,
          after: active,
        }),
      });
      await insertAvailabilityAudit(database, {
        eventId: '01890d57-02d8-7cc1-98a1-123456789d13',
        eventType: 'package_soft_deleted',
        occurredAt: deleteTwo,
        envelope: moderationEnvelope({
          action: 'soft_delete',
          before: active,
          after: secondDeletion,
        }),
      });
      await insertAvailabilityAudit(database, {
        eventId: '01890d57-02d8-7cc1-98a1-123456789d14',
        eventType: 'package_restored',
        occurredAt: restoreTwo,
        envelope: moderationEnvelope({
          action: 'restore',
          before: secondDeletion,
          after: active,
        }),
      });
      await database.query(`
        update workshop_packages
        set updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, restoreTwo]);

      await applyAvailabilityMigrationAtomically(database);
      const backfilled = await database.query<{
        availability_revision: number;
        availability_updated_at: Date;
        package_record_id: string;
      }>(`
        select package_record_id, availability_revision::int,
          availability_updated_at
        from workshop_packages
        order by package_record_id
      `);
      expect(backfilled.rows.map((row) => ({
        ...row,
        availability_updated_at: new Date(row.availability_updated_at).toISOString(),
      }))).toEqual([
        {
          package_record_id: packageRecordId,
          availability_revision: 4,
          availability_updated_at: restoreTwo,
        },
        {
          package_record_id: baselinePackageRecordId,
          availability_revision: 0,
          availability_updated_at: '2026-07-20T00:05:00.000Z',
        },
      ]);

      const factUpdatedAt = '2026-07-20T00:10:00.000Z';
      await database.query(`
        update workshop_packages
        set updated_at = $2
        where package_record_id = $1
      `, [baselinePackageRecordId, factUpdatedAt]);
      await expect(database.query(`
        update workshop_packages
        set availability_revision = availability_revision + 2
        where package_record_id = $1
      `, [baselinePackageRecordId])).rejects.toThrow(
        'availability tuple is immutable without a state transition',
      );
      await expect(database.query(`
        update workshop_packages
        set updated_at = '2026-07-20T00:04:59.999Z'
        where package_record_id = $1
      `, [baselinePackageRecordId])).rejects.toThrow(
        'workshop_packages_availability_time',
      );

      const withdrawnAt = '2026-07-20T05:00:00.000Z';
      await expect(database.query(`
        update workshop_packages
        set deleted_at = $2, deleted_by_profile_id = null,
          availability_revision = 5, availability_updated_at = $2, updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, withdrawnAt])).rejects.toThrow(
        'Invalid Workshop package availability transition',
      );
      await expect(database.query(`
        update workshop_packages
        set deleted_at = $2, deleted_by_profile_id = $3,
          availability_updated_at = $2, updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, withdrawnAt, profileId])).rejects.toThrow(
        'Invalid Workshop package availability transition',
      );
      await database.query(`
        update workshop_packages
        set deleted_at = $2, deleted_by_profile_id = $3,
          availability_revision = 5, availability_updated_at = $2, updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, withdrawnAt, profileId]);
      await expect(database.query(`
        update workshop_packages
        set deleted_at = null, deleted_by_profile_id = null,
          availability_revision = 6, availability_updated_at = $2, updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, withdrawnAt])).rejects.toThrow(
        'Invalid Workshop package availability transition',
      );
      const restoredAt = '2026-07-20T06:00:00.000Z';
      await database.query(`
        update workshop_packages
        set deleted_at = null, deleted_by_profile_id = null,
          availability_revision = 6, availability_updated_at = $2, updated_at = $2
        where package_record_id = $1
      `, [packageRecordId, restoredAt]);

      await expect(database.query(`
        insert into workshop_packages (
          package_record_id, type, slug, owner_profile_id, publisher_id,
          created_by_profile_id, created_at, updated_at, availability_updated_at
        ) values ($1, 'mod', 'bad_epoch', $2, $3, $2, $4, $4, $5)
      `, [
        '01890d57-02d8-7cc1-98a1-123456789d03',
        profileId,
        publisherId,
        createdAt,
        '2026-07-20T00:00:01.000Z',
      ])).rejects.toThrow('must start active at availability revision zero');

      await expect(database.query(`
        update workshop_package_audit_events
        set event_type = 'rewritten'
        where event_id = $1
      `, ['01890d57-02d8-7cc1-98a1-123456789d11'])).rejects.toThrow(
        'Workshop package audit event history is immutable',
      );
      await expect(database.query(`
        delete from workshop_package_audit_events where event_id = $1
      `, ['01890d57-02d8-7cc1-98a1-123456789d11'])).rejects.toThrow(
        'Workshop package audit event history is immutable',
      );
      await database.query(`
        delete from workshop_packages where package_record_id = $1
      `, [packageRecordId]);
      const cascadedAudits = await database.query<{ count: number }>(`
        select count(*)::int as count
        from workshop_package_audit_events
        where package_record_id = $1
      `, [packageRecordId]);
      expect(cascadedAudits.rows).toEqual([{ count: 0 }]);

      await database.exec('set session_replication_role = replica');
      try {
        await database.query(`
          update workshop_packages
          set first_published_at = '2026-07-20T07:00:00.000Z',
            availability_revision = 9007199254740990
          where package_record_id = $1
        `, [baselinePackageRecordId]);
        await expect(database.query(`
          update workshop_packages
          set availability_revision = 9007199254740992
          where package_record_id = $1
        `, [baselinePackageRecordId])).rejects.toThrow(
          'workshop_packages_availability_revision_range',
        );
      } finally {
        await database.exec('set session_replication_role = origin');
      }
    } finally {
      await database.close();
    }
  }, 120_000);

  it.each([
    'deleted-without-audit',
    'final-state-mismatch',
    'equal-event-time',
    'actor-mismatch',
    'future-envelope',
  ] as const)('fails closed and rolls back %s history', async (invalidHistory) => {
    const database = await createPreAvailabilityDatabase();
    const deletedAt = '2026-07-20T01:00:00.000Z';
    const active: AvailabilityState = {
      deletedAt: null,
      deletedByProfileId: null,
    };
    const deleted: AvailabilityState = {
      deletedAt,
      deletedByProfileId: profileId,
    };

    try {
      await insertPackage(database);
      if (invalidHistory !== 'final-state-mismatch') {
        await database.query(`
          update workshop_packages
          set deleted_at = $2, deleted_by_profile_id = $3, updated_at = $2
          where package_record_id = $1
        `, [packageRecordId, deletedAt, profileId]);
      }
      if (invalidHistory !== 'deleted-without-audit') {
        await insertAvailabilityAudit(database, {
          eventId: '01890d57-02d8-7cc1-98a1-123456789d21',
          eventType: 'package_soft_deleted',
          occurredAt: deletedAt,
          envelope: moderationEnvelope({
            action: 'soft_delete',
            actorProfileId: invalidHistory === 'actor-mismatch'
              ? '01890d57-02d8-7cc1-98a1-123456789d99'
              : profileId,
            before: active,
            after: deleted,
            schemaVersion: invalidHistory === 'future-envelope' ? 2 : 1,
          }),
        });
      }
      if (invalidHistory === 'equal-event-time') {
        await database.query(`
          update workshop_packages
          set deleted_at = null, deleted_by_profile_id = null,
            updated_at = $2::timestamp with time zone + interval '1 second'
          where package_record_id = $1
        `, [packageRecordId, deletedAt]);
        await insertAvailabilityAudit(database, {
          eventId: '01890d57-02d8-7cc1-98a1-123456789d22',
          eventType: 'package_restored',
          occurredAt: deletedAt,
          envelope: moderationEnvelope({
            action: 'restore',
            before: deleted,
            after: active,
          }),
        });
      }

      await expect(applyAvailabilityMigrationAtomically(database)).rejects.toThrow(
        'Workshop package availability audit history is invalid',
      );
      const columns = await database.query<{ column_name: string }>(`
        select column_name
        from information_schema.columns
        where table_schema = 'public'
          and table_name = 'workshop_packages'
          and column_name in ('availability_revision', 'availability_updated_at')
      `);
      expect(columns.rows).toEqual([]);
    } finally {
      await database.close();
    }
  }, 120_000);
});
