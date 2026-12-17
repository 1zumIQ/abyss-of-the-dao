import { expect, it, vi } from 'vitest';

import { createWorkshopPGliteTestDatabase } from '@daoyuan/database/testing/workshop/pglite';
import { seedWorkshopProfileUsage, seedWorkshopPublisherProfile } from '@daoyuan/database/testing/workshop/fixtures';
import { workshopIdentity } from './provision';

let fixture: Awaited<ReturnType<typeof createWorkshopPGliteTestDatabase>>;

vi.mock('@/platform/database', () => ({
  withWorkshopDb: (operation: Parameters<typeof fixture.execute>[0], environment: NodeJS.ProcessEnv) => {
    expect(environment.DAOYUAN_ENVIRONMENT).toBe('preview');
    return fixture.execute(operation);
  },
}));

it('keeps planning read-only and grants the selected role only after administrator bootstrap', async () => {
  fixture = await createWorkshopPGliteTestDatabase();
  try {
    const profileId = '01890d57-02d8-7cc1-98a1-123456789abc';
    const publisherId = `pub_v1_${'a'.repeat(32)}`;
    await seedWorkshopPublisherProfile(fixture, { profileId, publisherId });
    await seedWorkshopProfileUsage(fixture, { profileId });
    const request = { target: 'preview', publisherId, apply: false } as const;
    const grant = { ...request, role: 'moderator' } as const;
    const environment = { DAOYUAN_ENVIRONMENT: 'production' };

    await expect(workshopIdentity.bootstrapAdmin(request, environment))
      .resolves.toMatchObject({ applied: false, targetProfileId: profileId });
    await expect(workshopIdentity.grantRole(grant, environment)).rejects.toMatchObject({ status: 'failed' });
    await workshopIdentity.bootstrapAdmin({ ...request, apply: true }, environment);
    await expect(workshopIdentity.grantRole(grant, environment))
      .resolves.toMatchObject({ mode: 'dry-run', publisherId, role: 'moderator' });
    await expect(workshopIdentity.grantRole({ ...grant, apply: true }, environment))
      .resolves.toMatchObject({ mode: 'applied', roles: ['moderator', 'admin'] });
    await expect(workshopIdentity.grantRole(grant, environment))
      .resolves.toMatchObject({ mode: 'unchanged', publisherId, roles: ['moderator', 'admin'] });
  } finally {
    await fixture.close();
  }
});
