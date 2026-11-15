import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { workshopPublisherProfiles, workshopRoleGrants } from '@daoyuan/database/workshop/schema';
import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import type { WorkshopPGliteTestDatabase } from '@daoyuan/database/tooling/workshop/local-pglite';

import { createWorkshopNotificationPeople } from './people';

let testDatabase: WorkshopPGliteTestDatabase;

const profiles = [
  { profileId: '019b1022-8a8e-7a86-96e8-3d458ac3b001', discordAccountId: '100000000000000001', publisherId: `pub_v1_${'1'.repeat(32)}`, lastKnownUsername: 'qingfeng', lastKnownDisplayName: '清风' },
  { profileId: '019b1022-8a8e-7a86-96e8-3d458ac3b002', discordAccountId: '100000000000000002', publisherId: `pub_v1_${'2'.repeat(32)}`, lastKnownUsername: 'moxuan', lastKnownDisplayName: '墨轩' },
  // A legacy profile without a recorded Discord account can be neither found nor named.
  { profileId: '019b1022-8a8e-7a86-96e8-3d458ac3b003', discordAccountId: null, publisherId: `pub_v1_${'3'.repeat(32)}`, lastKnownUsername: 'qinglegacy', lastKnownDisplayName: '清风旧号' },
];

beforeEach(async () => {
  testDatabase = await createWorkshopPGliteTestDatabase();
  await testDatabase.execute(async (database) => {
    await database.insert(workshopPublisherProfiles).values(profiles.map((profile, index) => ({
      ...profile,
      discordSubjectKey: `dsk_v1_${String(index).repeat(64)}`,
      publicDisplayName: profile.lastKnownDisplayName,
    })));
    await database.insert(workshopRoleGrants).values([
      { roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac3c001', profileId: profiles[0]!.profileId, role: 'moderator', grantSource: 'operator' },
      { roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac3c002', profileId: profiles[1]!.profileId, role: 'moderator', grantSource: 'operator', grantedAt: new Date('2026-01-01T00:00:00Z'), revokedAt: new Date('2026-02-01T00:00:00Z'), revokedByProfileId: profiles[0]!.profileId },
      { roleGrantId: '019b1022-8a8e-7a86-96e8-3d458ac3c003', profileId: profiles[2]!.profileId, role: 'moderator', grantSource: 'operator' },
    ]);
  });
});

afterEach(async () => {
  await testDatabase.close();
});

describe('notification people directory', () => {
  it('finds people by name or @username with their Discord account, and wildcards match themselves', async () => {
    const people = createWorkshopNotificationPeople(testDatabase.execute);
    await expect(people.search('清')).resolves.toEqual([
      { discordId: '100000000000000001', publisherId: profiles[0]!.publisherId, displayName: '清风', username: 'qingfeng' },
    ]);
    await expect(people.search('@MOX')).resolves.toMatchObject([{ discordId: '100000000000000002' }]);
    await expect(people.search('%')).resolves.toEqual([]);
  });

  it('lists the current holders of a role who can receive notifications', async () => {
    const people = createWorkshopNotificationPeople(testDatabase.execute);
    // The revoked grant and the profile without a Discord account are left out.
    await expect(people.roleMembers('moderator')).resolves.toMatchObject([{ discordId: '100000000000000001' }]);
    await expect(people.roleMembers('admin')).resolves.toEqual([]);
  });

  it('names recipients by Discord account and senders by publisher ID', async () => {
    const people = createWorkshopNotificationPeople(testDatabase.execute);
    const named = await people.byDiscordIds(['100000000000000002', '199999999999999999']);
    expect(named).toEqual([{ discordId: '100000000000000002', publisherId: profiles[1]!.publisherId, displayName: '墨轩', username: 'moxuan' }]);
    await expect(people.byDiscordIds([])).resolves.toEqual([]);
    await expect(people.byPublisherId(profiles[2]!.publisherId)).resolves.toEqual({ publisherId: profiles[2]!.publisherId, displayName: '清风旧号', username: 'qinglegacy' });
  });
});
