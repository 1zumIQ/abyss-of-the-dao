import { describe, expect, it } from 'vitest';
import {
  createDrizzleWorkshopOperatorProfileReader,
} from '@daoyuan/workshop-governance/identity/server/operator-profile';

import {
  seedWorkshopAccounts,
  openWorkshopPersistenceDatabasePerTest,
} from '../../../../../../tooling/testing/workshop-persistence-fixture';
import { createWorkshopOperatorWhoamiHandler } from './whoami';

const operatorToken = 'b3BlcmF0b3ItdG9rZW4tZm9yLXByZXZpZXctMDEyMzQ1Njc4OQ';
const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
const publisherId = `pub_v1_${'a'.repeat(32)}`;

const testDatabase = openWorkshopPersistenceDatabasePerTest();

describe('Workshop operator whoami', () => {
  it('answers the configured administrator from the Profile store and refuses it once banned', async () => {
    const { database, execute } = testDatabase;
    await seedWorkshopAccounts(testDatabase, [{
      profileId,
      discordSubjectKey: `dsk_v1_${'a'.repeat(64)}`,
      publisherId,
      lastKnownUsername: 'admin',
      lastKnownDisplayName: 'admin',
      usage: false,
      roleGrants: [{
        roleGrantId: '01890d57-02d8-7cc1-98a1-123456789abe',
        role: 'admin',
        grantSource: 'bootstrap',
        grantedByProfileId: null,
      }],
    }]);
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
