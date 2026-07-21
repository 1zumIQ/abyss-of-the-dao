import { readFile, readdir } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  deriveDiscordPublicDisplayName,
  type AuthIdentitySnapshot,
} from '@daoyuan/auth/contracts';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it } from 'vitest';

const migrationDirectory = resolve(
  dirname(fileURLToPath(import.meta.url)),
  '../../../../drizzle',
);
const publicProjectionMigrationName = '20260721035809_spotty_ogun.sql';

type LegacyProfileFixture = Readonly<{
  identitySnapshot: AuthIdentitySnapshot;
  profileId: string;
  publisherId: string;
  subjectKey: string;
  updatedAt: string;
}>;

async function applyMigration(database: PGlite, migrationName: string): Promise<void> {
  const migration = await readFile(resolve(migrationDirectory, migrationName), 'utf8');
  for (const statement of migration.split('--> statement-breakpoint')) {
    if (statement.trim().length > 0) await database.exec(statement);
  }
}

async function createPrePublicProjectionDatabase(): Promise<PGlite> {
  const database = new PGlite();
  const migrationNames = (await readdir(migrationDirectory))
    .filter((name) => name.endsWith('.sql') && name < publicProjectionMigrationName)
    .sort();
  for (const migrationName of migrationNames) {
    await applyMigration(database, migrationName);
  }
  return database;
}

async function applyPublicProjectionMigrationAtomically(database: PGlite): Promise<void> {
  await database.exec('begin');
  try {
    await applyMigration(database, publicProjectionMigrationName);
    await database.exec('commit');
  } catch (error) {
    await database.exec('rollback');
    throw error;
  }
}

async function insertLegacyProfile(
  database: PGlite,
  fixture: LegacyProfileFixture,
): Promise<void> {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name, last_known_avatar_hash,
      created_at, updated_at, last_seen_at, identity_snapshot_observed_at
    ) values ($1, $2, $3, $4, $5, $6, $7, $7, $7, $7)
  `, [
    fixture.profileId,
    fixture.subjectKey,
    fixture.publisherId,
    fixture.identitySnapshot.username,
    fixture.identitySnapshot.displayName,
    fixture.identitySnapshot.avatarHash,
    fixture.updatedAt,
  ]);
}

describe('Workshop publisher public projection migration', () => {
  it('backfills exactly the shared TypeScript projector and establishes epoch zero', async () => {
    const database = await createPrePublicProjectionDatabase();
    const emojiLimit = '\ud83d\ude00'.repeat(50);
    const trimmableWhitespace = [
      ' ', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004',
      '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u202f', '\u205f',
      '\u3000', '\ufeff',
    ].join('');
    const fixtures: readonly LegacyProfileFixture[] = [
      {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d20',
        publisherId: `pub_v1_${'a'.repeat(32)}`,
        subjectKey: `dsk_v1_${'a'.repeat(64)}`,
        identitySnapshot: {
          username: 'fallback_a',
          displayName: '\u00a0E\u0301clair\u3000',
          avatarHash: null,
        },
        updatedAt: '2026-07-20T01:00:00.000Z',
      },
      {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d21',
        publisherId: `pub_v1_${'b'.repeat(32)}`,
        subjectKey: `dsk_v1_${'b'.repeat(64)}`,
        identitySnapshot: {
          username: ' safe_bidi_fallback ',
          displayName: 'Unsafe\u202eName',
          avatarHash: 'abcdef',
        },
        updatedAt: '2026-07-20T02:00:00.000Z',
      },
      {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d22',
        publisherId: `pub_v1_${'c'.repeat(32)}`,
        subjectKey: `dsk_v1_${'c'.repeat(64)}`,
        identitySnapshot: {
          username: 'c0_fallback',
          displayName: 'Unsafe\nName',
          avatarHash: null,
        },
        updatedAt: '2026-07-20T03:00:00.000Z',
      },
      {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d23',
        publisherId: `pub_v1_${'d'.repeat(32)}`,
        subjectKey: `dsk_v1_${'d'.repeat(64)}`,
        identitySnapshot: {
          username: 'c1_fallback',
          displayName: 'Unsafe\u0085Name',
          avatarHash: null,
        },
        updatedAt: '2026-07-20T04:00:00.000Z',
      },
      {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d24',
        publisherId: `pub_v1_${'e'.repeat(32)}`,
        subjectKey: `dsk_v1_${'e'.repeat(64)}`,
        identitySnapshot: {
          username: 'emoji_fallback',
          displayName: emojiLimit,
          avatarHash: null,
        },
        updatedAt: '2026-07-20T05:00:00.000Z',
      },
    ];

    try {
      for (const fixture of fixtures) await insertLegacyProfile(database, fixture);
      await applyPublicProjectionMigrationAtomically(database);

      const rows = await database.query<{
        profile_id: string;
        public_display_name: string;
        public_projection_changed_at: Date;
        public_projection_revision: number;
      }>(`
        select profile_id, public_display_name,
          public_projection_revision::int, public_projection_changed_at
        from workshop_publisher_profiles
        order by profile_id
      `);
      expect(rows.rows.map((row) => ({
        profileId: row.profile_id,
        publicDisplayName: row.public_display_name,
        publicProjectionRevision: row.public_projection_revision,
        publicProjectionChangedAt: new Date(row.public_projection_changed_at).toISOString(),
      }))).toEqual(fixtures.map((fixture) => ({
        profileId: fixture.profileId,
        publicDisplayName: deriveDiscordPublicDisplayName(fixture.identitySnapshot),
        publicProjectionRevision: 0,
        publicProjectionChangedAt: fixture.updatedAt,
      })));

      const parityCases = [
        '\u00a0E\u0301clair\u3000',
        `${trimmableWhitespace}Trimmed${trimmableWhitespace}`,
        'Unsafe\u202eName',
        'Unsafe\nName',
        'Unsafe\u0085Name',
        'Unsafe\u2028Name',
        'Unsafe\u2029Name',
        emojiLimit,
      ] as const;
      for (const displayName of parityCases) {
        const projected = await database.query<{ public_display_name: string | null }>(`
          select coalesce(
            workshop_try_public_display_name($1),
            workshop_try_public_display_name($2)
          ) as public_display_name
        `, [displayName, 'safe_fallback']);
        const identitySnapshot = {
          username: 'safe_fallback',
          displayName,
          avatarHash: null,
        };
        expect(projected.rows[0]?.public_display_name)
          .toBe(deriveDiscordPublicDisplayName(identitySnapshot));
      }
      const emojiBoundary = await database.query<{
        accepted_50: string | null;
        accepted_51: string | null;
        length_50: number;
        length_51: number;
      }>(`
        select workshop_utf16_length($1)::int as length_50,
          workshop_utf16_length($2)::int as length_51,
          workshop_try_public_display_name($1) as accepted_50,
          workshop_try_public_display_name($2) as accepted_51
      `, [emojiLimit, '\ud83d\ude00'.repeat(51)]);
      expect(emojiBoundary.rows).toEqual([{
        accepted_50: emojiLimit,
        accepted_51: null,
        length_50: 100,
        length_51: 102,
      }]);
    } finally {
      await database.close();
    }
  });

  it('guards the public projection as one monotonic authority tuple', async () => {
    const database = await createPrePublicProjectionDatabase();
    const profileId = '01890d57-02d8-7cc1-98a1-123456789d26';
    const createdAt = '2026-07-20T07:00:00.000Z';
    const changedAt = '2026-07-20T08:00:00.000Z';
    try {
      await applyPublicProjectionMigrationAtomically(database);
      await expect(database.query(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name,
          public_projection_revision
        ) values ($1, $2, $3, 'invalid_epoch', 'Invalid epoch', 1)
      `, [
        '01890d57-02d8-7cc1-98a1-123456789d27',
        `dsk_v1_${'7'.repeat(64)}`,
        `pub_v1_${'7'.repeat(32)}`,
      ])).rejects.toThrow('public projection must start at revision zero');
      await database.query(`
        insert into workshop_publisher_profiles (
          profile_id, discord_subject_key, publisher_id,
          last_known_username, last_known_display_name,
          created_at, updated_at, last_seen_at, identity_snapshot_observed_at
        ) values ($1, $2, $3, 'direct_user', ' Direct ', $4, $4, $4, $4)
      `, [
        profileId,
        `dsk_v1_${'6'.repeat(64)}`,
        `pub_v1_${'6'.repeat(32)}`,
        createdAt,
      ]);
      const initial = await database.query<{
        public_display_name: string;
        public_projection_changed_at: Date;
        public_projection_revision: number;
      }>(`
        select public_display_name, public_projection_revision::int,
          public_projection_changed_at
        from workshop_publisher_profiles where profile_id = $1
      `, [profileId]);
      expect(initial.rows.map((row) => ({
        ...row,
        public_projection_changed_at:
          new Date(row.public_projection_changed_at).toISOString(),
      }))).toEqual([{
        public_display_name: 'Direct',
        public_projection_revision: 0,
        public_projection_changed_at: createdAt,
      }]);

      await database.query(`
        update workshop_publisher_profiles
        set last_known_avatar_hash = 'abcdef', updated_at = $2
        where profile_id = $1
      `, [profileId, changedAt]);
      await expect(database.query(`
        update workshop_publisher_profiles
        set public_projection_revision = 1
        where profile_id = $1
      `, [profileId])).rejects.toThrow(
        'public projection is immutable without a name change',
      );
      await expect(database.query(`
        update workshop_publisher_profiles
        set last_known_display_name = 'Next', public_display_name = 'Next',
          updated_at = $2
        where profile_id = $1
      `, [profileId, changedAt])).rejects.toThrow(
        'Invalid Workshop publisher public projection transition',
      );
      await database.query(`
        update workshop_publisher_profiles
        set last_known_display_name = 'Next', public_display_name = 'Next',
          public_projection_revision = 1,
          public_projection_changed_at = $2, updated_at = $2
        where profile_id = $1
      `, [profileId, changedAt]);
      await expect(database.query(`
        update workshop_publisher_profiles
        set last_known_display_name = ' Next ', public_display_name = ' Next ',
          public_projection_revision = 2,
          public_projection_changed_at = $2::timestamptz + interval '1 second',
          updated_at = $2::timestamptz + interval '1 second'
        where profile_id = $1
      `, [profileId, changedAt])).rejects.toThrow(
        'workshop_publisher_profiles_public_display_name',
      );
    } finally {
      await database.close();
    }
  });

  it.each([
    ['an overlong UTF-16 display name', '\ud83d\ude00'.repeat(51), 'safe_username'],
    ['no safe candidate', 'Unsafe\u202eName', 'Unsafe\nUsername'],
  ])('fails closed for %s', async (_label, displayName, username) => {
    const database = await createPrePublicProjectionDatabase();
    try {
      await insertLegacyProfile(database, {
        profileId: '01890d57-02d8-7cc1-98a1-123456789d25',
        publisherId: `pub_v1_${'f'.repeat(32)}`,
        subjectKey: `dsk_v1_${'f'.repeat(64)}`,
        identitySnapshot: { username, displayName, avatarHash: null },
        updatedAt: '2026-07-20T06:00:00.000Z',
      });
      await expect(applyPublicProjectionMigrationAtomically(database)).rejects.toThrow(
        'Workshop publisher identity has no safe public display name',
      );
      const columns = await database.query<{ count: number }>(`
        select count(*)::int as count
        from information_schema.columns
        where table_name = 'workshop_publisher_profiles'
          and column_name = 'public_display_name'
      `);
      expect(columns.rows).toEqual([{ count: 0 }]);
    } finally {
      await database.close();
    }
  });
});
