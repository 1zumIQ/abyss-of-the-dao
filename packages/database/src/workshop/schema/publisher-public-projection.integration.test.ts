import {
  deriveDiscordPublicDisplayName,
  discordPublicDisplayNameSchema,
  type AuthIdentitySnapshot,
} from '@daoyuan/auth/contracts';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';

// The projection guard trigger RAISEs SQLSTATE 23514 without a constraint name;
// CHECK violations carry their constraint name.
const guardTriggerRejection = { code: '23514', constraint: undefined } as const;
const checkViolation = (constraint: string) => ({ code: '23514', constraint });

const profileId = '01890d57-02d8-7cc1-98a1-123456789d20';
const subjectKey = `dsk_v1_${'a'.repeat(64)}`;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const createdAt = '2026-07-20T07:00:00.000Z';
const changedAt = '2026-07-20T08:00:00.000Z';

const trimmableWhitespace = [
  ' ', '\u00a0', '\u1680', '\u2000', '\u2001', '\u2002', '\u2003', '\u2004',
  '\u2005', '\u2006', '\u2007', '\u2008', '\u2009', '\u200a', '\u202f', '\u205f',
  '\u3000', '\ufeff',
].join('');
const emojiLimit = '\ud83d\ude00'.repeat(50);
const emojiOverLimit = '\ud83d\ude00'.repeat(51);
const familyEmoji =
  '\ud83d\udc69\u200d\ud83d\udc69\u200d\ud83d\udc67\u200d\ud83d\udc66';

type ProjectionFixture = Readonly<{
  identitySnapshot: AuthIdentitySnapshot;
  label: string;
}>;

const projectionFixtures: readonly ProjectionFixture[] = [
  {
    label: 'NFC normalization and surrounding whitespace',
    identitySnapshot: {
      username: 'fallback',
      displayName: '\u00a0E\u0301clair\u3000',
      avatarHash: null,
    },
  },
  {
    label: 'the complete non-control ECMAScript trim set',
    identitySnapshot: {
      username: 'fallback',
      displayName: `${trimmableWhitespace}Trimmed${trimmableWhitespace}`,
      avatarHash: null,
    },
  },
  {
    label: 'C0 control fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\nName',
      avatarHash: null,
    },
  },
  {
    label: 'C1 control fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u0085Name',
      avatarHash: null,
    },
  },
  {
    label: 'Arabic letter mark fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u061cName',
      avatarHash: null,
    },
  },
  {
    label: 'left-to-right mark fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u200eName',
      avatarHash: null,
    },
  },
  {
    label: 'line separator fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u2028Name',
      avatarHash: null,
    },
  },
  {
    label: 'paragraph separator fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u2029Name',
      avatarHash: null,
    },
  },
  {
    label: 'bidi embedding fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u202aName',
      avatarHash: null,
    },
  },
  {
    label: 'bidi isolate fallback',
    identitySnapshot: {
      username: ' safe_fallback ',
      displayName: 'Unsafe\u2066Name',
      avatarHash: null,
    },
  },
  {
    label: 'emoji ZWJ preservation',
    identitySnapshot: {
      username: 'fallback',
      displayName: ` ${familyEmoji} `,
      avatarHash: null,
    },
  },
  {
    label: 'the exact UTF-16 public-name limit',
    identitySnapshot: {
      username: 'fallback',
      displayName: emojiLimit,
      avatarHash: null,
    },
  },
];

let testDatabase: WorkshopPGliteTestDatabase;
let database: PGlite;

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  database = testDatabase.database;
});

afterEach(async () => {
  await testDatabase.close();
});

async function insertBaseProfile(): Promise<void> {
  await database.query(`
    insert into workshop_publisher_profiles (
      profile_id, discord_subject_key, publisher_id,
      last_known_username, last_known_display_name,
      created_at, updated_at, last_seen_at, identity_snapshot_observed_at
    ) values ($1, $2, $3, 'direct_user', ' Direct ', $4, $4, $4, $4)
  `, [profileId, subjectKey, publisherId, createdAt]);
}

async function readPublicProjection(): Promise<{
  publicDisplayName: string;
  publicProjectionChangedAt: string;
  publicProjectionRevision: number;
}> {
  const result = await database.query<{
    public_display_name: string;
    public_projection_changed_at: Date;
    public_projection_revision: number;
  }>(`
    select public_display_name, public_projection_revision::int,
      public_projection_changed_at
    from workshop_publisher_profiles
    where profile_id = $1
  `, [profileId]);
  const row = result.rows[0]!;
  return {
    publicDisplayName: row.public_display_name,
    publicProjectionRevision: row.public_projection_revision,
    publicProjectionChangedAt: new Date(row.public_projection_changed_at).toISOString(),
  };
}

describe('Workshop publisher public projection', () => {
  it('keeps the final SQL Unicode projector equivalent to the shared TypeScript projector', async () => {
    for (const fixture of projectionFixtures) {
      const { displayName, username } = fixture.identitySnapshot;
      const result = await database.query<{
        display_name_utf16_length: number;
        public_display_name: string | null;
      }>(`
        select workshop_utf16_length($1)::int as display_name_utf16_length,
          coalesce(
            workshop_try_public_display_name($1),
            workshop_try_public_display_name($2)
          ) as public_display_name
      `, [displayName, username]);

      expect(
        result.rows[0]?.display_name_utf16_length,
        `${fixture.label} UTF-16 length`,
      ).toBe(displayName.length);
      expect(
        result.rows[0]?.public_display_name,
        `${fixture.label} public projection`,
      ).toBe(deriveDiscordPublicDisplayName(fixture.identitySnapshot));
    }

    const boundary = await database.query<{
      accepted: string | null;
      utf16_length: number;
    }>(`
      select workshop_utf16_length($1)::int as utf16_length,
        workshop_try_public_display_name($1) as accepted
    `, [emojiOverLimit]);
    expect(boundary.rows).toEqual([{
      accepted: null,
      utf16_length: 102,
    }]);
    expect(discordPublicDisplayNameSchema.safeParse(emojiOverLimit).success).toBe(false);
  });

  it('establishes a fresh epoch and fails closed when no safe name exists', async () => {
    await expect(database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name,
        public_projection_revision
      ) values ($1, $2, $3, 'invalid_epoch', 'Invalid epoch', 1)
    `, [
      '01890d57-02d8-7cc1-98a1-123456789d21',
      `dsk_v1_${'b'.repeat(64)}`,
      `pub_v1_${'b'.repeat(32)}`,
    ])).rejects.toMatchObject(guardTriggerRejection);

    await insertBaseProfile();
    await expect(readPublicProjection()).resolves.toEqual({
      publicDisplayName: 'Direct',
      publicProjectionRevision: 0,
      publicProjectionChangedAt: createdAt,
    });

    const unsafeSnapshot = {
      username: 'Unsafe\nUsername',
      displayName: 'Unsafe\u202eName',
      avatarHash: null,
    };
    expect(() => deriveDiscordPublicDisplayName(unsafeSnapshot)).toThrow(expect.objectContaining({
      name: 'ZodError',
      issues: [expect.objectContaining({ code: 'custom', path: [] })],
    }));
    await expect(database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, $4, $5)
    `, [
      '01890d57-02d8-7cc1-98a1-123456789d22',
      `dsk_v1_${'c'.repeat(64)}`,
      `pub_v1_${'c'.repeat(32)}`,
      unsafeSnapshot.username,
      unsafeSnapshot.displayName,
    ])).rejects.toMatchObject(guardTriggerRejection);
    const unsafeRows = await database.query<{ count: number }>(`
      select count(*)::int as count
      from workshop_publisher_profiles
      where profile_id = '01890d57-02d8-7cc1-98a1-123456789d22'
    `);
    expect(unsafeRows.rows).toEqual([{ count: 0 }]);
  });

  it('guards name, revision and timestamp as one atomic monotonic tuple', async () => {
    await insertBaseProfile();
    const initialProjection = {
      publicDisplayName: 'Direct',
      publicProjectionRevision: 0,
      publicProjectionChangedAt: createdAt,
    };

    await database.query(`
      update workshop_publisher_profiles
      set last_known_avatar_hash = 'abcdef', updated_at = $2
      where profile_id = $1
    `, [profileId, changedAt]);
    await expect(readPublicProjection()).resolves.toEqual(initialProjection);

    await expect(database.query(`
      update workshop_publisher_profiles
      set public_projection_revision = 1
      where profile_id = $1
    `, [profileId])).rejects.toMatchObject(guardTriggerRejection);
    await expect(readPublicProjection()).resolves.toEqual(initialProjection);

    const invalidTransitions = [
      {
        label: 'unchanged revision and timestamp',
        revision: 0,
        projectionChangedAt: createdAt,
        updatedAt: changedAt,
      },
      {
        label: 'skipped revision',
        revision: 2,
        projectionChangedAt: changedAt,
        updatedAt: changedAt,
      },
      {
        label: 'non-increasing projection timestamp',
        revision: 1,
        projectionChangedAt: createdAt,
        updatedAt: changedAt,
      },
      {
        label: 'projection timestamp after the row update',
        revision: 1,
        projectionChangedAt: changedAt,
        updatedAt: '2026-07-20T07:30:00.000Z',
      },
    ] as const;

    for (const transition of invalidTransitions) {
      await expect(database.query(`
        update workshop_publisher_profiles
        set last_known_display_name = 'Next', public_display_name = 'Next',
          public_projection_revision = $2,
          public_projection_changed_at = $3,
          updated_at = $4
        where profile_id = $1
      `, [
        profileId,
        transition.revision,
        transition.projectionChangedAt,
        transition.updatedAt,
      ]), transition.label).rejects.toMatchObject(guardTriggerRejection);
      await expect(readPublicProjection()).resolves.toEqual(initialProjection);
    }

    await database.query(`
      update workshop_publisher_profiles
      set last_known_display_name = 'Next', public_display_name = 'Next',
        public_projection_revision = 1,
        public_projection_changed_at = $2,
        updated_at = $2
      where profile_id = $1
    `, [profileId, changedAt]);
    const nextProjection = {
      publicDisplayName: 'Next',
      publicProjectionRevision: 1,
      publicProjectionChangedAt: changedAt,
    };
    await expect(readPublicProjection()).resolves.toEqual(nextProjection);

    await expect(database.query(`
      update workshop_publisher_profiles
      set public_projection_revision = 2,
        public_projection_changed_at = $2::timestamptz + interval '1 second',
        updated_at = $2::timestamptz + interval '1 second'
      where profile_id = $1
    `, [profileId, changedAt])).rejects.toMatchObject(guardTriggerRejection);
    await expect(readPublicProjection()).resolves.toEqual(nextProjection);

    await expect(database.query(`
      update workshop_publisher_profiles
      set last_known_display_name = ' Next ', public_display_name = ' Next ',
        public_projection_revision = 2,
        public_projection_changed_at = $2::timestamptz + interval '1 second',
        updated_at = $2::timestamptz + interval '1 second'
      where profile_id = $1
    `, [profileId, changedAt])).rejects.toMatchObject(checkViolation('workshop_publisher_profiles_public_display_name'));
    await expect(readPublicProjection()).resolves.toEqual(nextProjection);
  });

  it('ignores attacker functions and temporary relation shadows', async () => {
    const shadowPackageRecordId = '01890d57-02d8-7cc1-98a1-123456789d24';
    await database.exec(`
      create schema attacker;
      create function attacker.workshop_try_public_display_name(value text)
      returns text language sql immutable as 'select value';
      create function attacker.workshop_utf16_length(value text)
      returns integer language sql immutable as 'select 1';
      create temporary table workshop_package_releases (
        package_record_id uuid not null
      );
      insert into pg_temp.workshop_package_releases (package_record_id)
      values ('${shadowPackageRecordId}');
      set search_path = pg_temp, attacker, public;
    `);

    const overlongName = 'x'.repeat(101);
    const projected = await database.query<{ public_display_name: string | null }>(`
      select public.workshop_try_public_display_name($1) as public_display_name
    `, [overlongName]);
    expect(projected.rows).toEqual([{ public_display_name: null }]);

    await database.query(`
      insert into public.workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'Safe fallback', $4)
    `, [profileId, subjectKey, publisherId, overlongName]);
    await expect(readPublicProjection()).resolves.toMatchObject({
      publicDisplayName: 'Safe fallback',
      publicProjectionRevision: 0,
    });

    await database.exec(`
      insert into public.workshop_packages (
        package_record_id, type, slug, owner_profile_id,
        publisher_id, created_by_profile_id
      ) values (
        '${shadowPackageRecordId}', 'mod', 'shadow',
        '${profileId}', '${publisherId}', '${profileId}'
      );
      delete from public.workshop_packages
      where package_record_id = '${shadowPackageRecordId}';
    `);
    const shadowRows = await database.query<{
      public_packages: number;
      temporary_releases: number;
    }>(`
      select
        (
          select count(*)::int
          from public.workshop_packages
          where package_record_id = $1
        ) as public_packages,
        (
          select count(*)::int
          from pg_temp.workshop_package_releases
          where package_record_id = $1
        ) as temporary_releases
    `, [shadowPackageRecordId]);
    expect(shadowRows.rows).toEqual([{
      public_packages: 0,
      temporary_releases: 1,
    }]);
  });

  it('accepts only JavaScript-safe security revisions', async () => {
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, security_revision
      ) values ($1, $2, $3, 'safe_revision', 'Safe revision', $4::bigint)
    `, [
      profileId,
      subjectKey,
      publisherId,
      Number.MAX_SAFE_INTEGER.toString(),
    ]);
    const accepted = await database.query<{ security_revision: string }>(`
      select security_revision::text
      from workshop_publisher_profiles
      where profile_id = $1
    `, [profileId]);
    expect(accepted.rows).toEqual([{
      security_revision: Number.MAX_SAFE_INTEGER.toString(),
    }]);

    await expect(database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name, security_revision
      ) values ($1, $2, $3, 'unsafe_revision', 'Unsafe revision', $4::bigint)
    `, [
      '01890d57-02d8-7cc1-98a1-123456789d23',
      `dsk_v1_${'d'.repeat(64)}`,
      `pub_v1_${'d'.repeat(32)}`,
      '9007199254740992',
    ])).rejects.toMatchObject(checkViolation('workshop_publisher_profiles_security_revision_range'));
  });
});
