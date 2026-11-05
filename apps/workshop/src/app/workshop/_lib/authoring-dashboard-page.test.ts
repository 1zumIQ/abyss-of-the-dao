import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  readPage: vi.fn(),
  withActor: vi.fn(),
  sessionKey: vi.fn(),
}));

vi.mock('@daoyuan/editor/authoring/server/dashboard-query', () => ({
  readAuthoringDashboardPage: mocks.readPage,
}));
vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: { withReadOnlyActor: mocks.withActor },
}));
vi.mock('@daoyuan/workshop-governance/identity/server/request-actor', () => ({
  readWorkshopSessionKey: mocks.sessionKey,
}));
vi.mock('@/app/workshop/_lib/private-page-request', () => ({
  createPrivateWorkshopPageRequest: async () => new Request('https://workshop.test/workshop/dashboard'),
}));

import { createUnprovisionedAuthoringDashboardPage, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { loadAuthoringDashboardInitialState } from './authoring-dashboard-page';

const actor = { profileId: 'profile', publisherId: 'publisher', status: 'active', roles: [] };
const transaction = {};

describe('authoring dashboard SSR page', () => {
  beforeEach(() => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
    mocks.readPage.mockReset();
    mocks.withActor.mockReset().mockImplementation(async (_request, callback) => ({
      actor,
      result: await callback(actor, transaction),
    }));
    mocks.sessionKey.mockReset().mockResolvedValue('session');
  });

  it('loads and validates the default mine page for the initial dashboard state', async () => {
    const page = createUnprovisionedAuthoringDashboardPage();
    mocks.readPage.mockImplementation(async (_transaction, _actor, query: WorkshopAuthoringDashboardQueryV1) => (
      createUnprovisionedAuthoringDashboardPage(query)
    ));

    await expect(loadAuthoringDashboardInitialState()).resolves.toMatchObject({
      kind: 'ready', sessionKey: 'session', dashboard: page,
    });
  });

  it('keeps the unauthenticated initial state when there is no session', async () => {
    mocks.sessionKey.mockResolvedValue(null);
    await expect(loadAuthoringDashboardInitialState()).resolves.toEqual({
      kind: 'unauthenticated', sessionKey: null,
    });
  });
});
