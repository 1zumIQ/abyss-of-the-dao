import { afterEach, describe, expect, it } from 'vitest';
import {
  createWorkshopPGliteTestDatabase,
  type WorkshopPGliteTestDatabase,
} from '@daoyuan/database/testing/workshop/pglite';

import { createDrizzleWorkshopOperatorProfileReader } from './operator-profile';

const adminProfileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherProfileId = '01890d57-02d8-7cc1-98a1-123456789abd';
const missingProfileId = '01890d57-02d8-7cc1-98a1-123456789abf';
const adminPublisherId = `pub_v1_${'a'.repeat(32)}`;
const otherPublisherId = `pub_v1_${'b'.repeat(32)}`;

const openDatabases: WorkshopPGliteTestDatabase[] = [];

async function createHarness() {
  const testDatabase = await createWorkshopPGliteTestDatabase();
  openDatabases.push(testDatabase);
  for (const [profileId, publisherId, hex, username] of [
    [adminProfileId, adminPublisherId, 'a', 'admin'],
    [publisherProfileId, otherPublisherId, 'b', 'publisher'],
  ] as const) {
    await testDatabase.database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, $4, $4)
    `, [profileId, `dsk_v1_${hex.repeat(64)}`, publisherId, username]);
  }
  await testDatabase.database.query(`
    insert into workshop_role_grants (
      role_grant_id, profile_id, role, grant_source
    ) values ('01890d57-02d8-7cc1-98a1-123456789abe', $1, 'admin', 'bootstrap')
  `, [adminProfileId]);
  return testDatabase;
}

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((database) => database.close()));
});

describe('Workshop operator Profile lookup', () => {
  it('resolves only an active administrator Profile by id', async () => {
    const { database, execute } = await createHarness();
    const reader = createDrizzleWorkshopOperatorProfileReader(execute);

    await expect(reader.readAdministrator(adminProfileId)).resolves.toEqual({
      kind: 'administrator',
      actor: {
        profileId: adminProfileId,
        publisherId: adminPublisherId,
        status: 'active',
        roles: ['admin'],
      },
    });
    await expect(reader.readAdministrator(publisherProfileId)).resolves.toMatchObject({
      kind: 'not-administrator',
      actor: { profileId: publisherProfileId, roles: [] },
    });
    await expect(reader.readAdministrator(missingProfileId)).resolves.toEqual({ kind: 'missing' });

    // Each call rereads the Profile, so a ban applies to the next request.
    await database.query(
      "update workshop_publisher_profiles set status = 'banned' where profile_id = $1",
      [adminProfileId],
    );
    await expect(reader.readAdministrator(adminProfileId)).resolves.toMatchObject({
      kind: 'inactive',
      actor: { status: 'banned', roles: ['admin'] },
    });
  });

  it('rejects a malformed profile id before any query', async () => {
    let queried = false;
    const reader = createDrizzleWorkshopOperatorProfileReader(async () => {
      queried = true;
      throw new Error('unreachable');
    });

    await expect(reader.readAdministrator('not-a-profile')).rejects.toThrow();
    expect(queried).toBe(false);
  });
});
