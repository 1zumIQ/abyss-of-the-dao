import { afterEach, describe, expect, it } from 'vitest';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import {
  createDrizzleWorkshopOperatorProfileReader,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';

import { createWorkshopOperatorWhoamiHandler } from './whoami';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

const openDatabases: WorkshopPGliteTestDatabase[] = [];

afterEach(async () => {
  await Promise.all(openDatabases.splice(0).map((database) => database.close()));
});

describe('Workshop operator whoami', () => {
  it('answers the configured administrator from the Profile store and refuses it once banned', async () => {
    const testDatabase = await createWorkshopPGliteTestDatabase();
    openDatabases.push(testDatabase);
    const { database, execute } = testDatabase;
    await database.query(`
      insert into workshop_publisher_profiles (
        profile_id, discord_subject_key, publisher_id,
        last_known_username, last_known_display_name
      ) values ($1, $2, $3, 'admin', 'admin')
    `, [profileId, `dsk_v1_${'a'.repeat(64)}`, publisherId]);
    await database.query(`
      insert into workshop_role_grants (role_grant_id, profile_id, role, grant_source)
      values ('01890d57-02d8-7cc1-98a1-123456789abe', $1, 'admin', 'bootstrap')
    `, [profileId]);
    const whoami = createWorkshopOperatorWhoamiHandler({
      admit: async () => {},
      environment: {
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_ENVIRONMENT: 'preview',
        DAOYUAN_WORKSHOP_OPERATOR_TOKEN: operatorToken,
        DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
      },
      profiles: createDrizzleWorkshopOperatorProfileReader(execute),
    });
    const request = () => new Request('https://workshop.example/workshop/api/operator/whoami', {
      headers: { authorization: `Bearer ${operatorToken}` },
    });

    const response = await whoami(request());
    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    expect(await response.json()).toEqual({
      schemaVersion: 1,
      data: {
        environment: 'preview',
        operator: { profileId, publisherId, roles: ['admin'] },
        permissions: ['identity.read', 'workshop.actor'],
      },
    });

    // Each request rereads the Profile, so a ban applies to the next one.
    await database.query(
      "update workshop_publisher_profiles set status = 'banned' where profile_id = $1",
      [profileId],
    );
    const refused = await whoami(request());
    expect(refused.status).toBe(403);
    expect(await refused.json()).toMatchObject({ data: { code: 'OPERATOR_PROFILE_FORBIDDEN' } });
  });
});
