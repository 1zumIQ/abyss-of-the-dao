import { beforeEach, describe, expect, it, vi } from 'vitest';
import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain/contracts';

const mocks = vi.hoisted(() => ({
  withReadOnlyActor: vi.fn(),
  hasSession: vi.fn(),
  readDashboard: vi.fn(),
  readDashboardPage: vi.fn(),
  readBasic: vi.fn(),
  readValidationFindings: vi.fn(),
}));

vi.mock('@/app/workshop/_lib/read-only-request-identity', () => ({
  workshopReadOnlyRequestIdentity: {
    withReadOnlyActor: mocks.withReadOnlyActor,
  },
}));

vi.mock('@daoyuan/workshop-governance/identity/server/request-actor', () => ({
  hasWorkshopSession: mocks.hasSession,
}));

vi.mock('@daoyuan/editor/authoring/server/dashboard-query', () => ({
  readAuthoringDashboard: mocks.readDashboard,
  readAuthoringDashboardPage: mocks.readDashboardPage,
}));

vi.mock('@daoyuan/editor/authoring/server/editor-query', () => ({
  readAuthoringValidationFindings: mocks.readValidationFindings,
}));

vi.mock('@daoyuan/editor/authoring/server/section-read-query', () => ({
  readAuthoringAssets: vi.fn(),
  readAuthoringEditorBasic: mocks.readBasic,
  readAuthoringEditorRelations: vi.fn(),
  readAuthoringEntry: vi.fn(),
  readAuthoringEntryList: vi.fn(),
  readAuthoringReadme: vi.fn(),
  readAuthoringStyle: vi.fn(),
  readAuthoringStyleList: vi.fn(),
}));

import { getWorkshopAuthoringDashboard } from './dashboard-read-handler';
import { getWorkshopAuthoringDashboardPage } from './dashboard-read-handler';
import { createUnprovisionedAuthoringDashboardPage, type WorkshopAuthoringDashboardQueryV1 } from '@daoyuan/editor/authoring/domain/dashboard-page';
import { workshopAuthoringSectionReadHandlers } from './section-read-handlers';
import {
  getWorkshopAuthoringValidationFindings,
} from './validation-findings-handler';

const origin = 'https://daoyuan.example';
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';

const actor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['creator'],
  capabilities: ['create_mod', 'edit_owned_mod', 'submit_owned_mod'],
} as const;

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'true');
  mocks.withReadOnlyActor.mockImplementation(
    async (_request, callback) => ({
      actor,
      result: await callback(actor, undefined),
    }),
  );
  mocks.hasSession.mockResolvedValue(false);
});
describe('Workshop authoring read HTTP handlers', () => {
  it('checks the exact zone flag before parameters, identity, or database work', async () => {
    vi.stubEnv('DAOYUAN_WORKSHOP_ZONE_ENABLED', 'TRUE');
    let parametersRead = false;
    const lazyParameters = {
      then() {
        parametersRead = true;
        throw new Error('Disabled routes must not read dynamic parameters');
      },
    } as unknown as Promise<Readonly<{ draftId: string }>>;

    const response = await workshopAuthoringSectionReadHandlers.getBasic(
      new Request(`${origin}/workshop/api/drafts/${draftId}/basic`),
      lazyParameters,
    );

    expect(response.status).toBe(404);
    expect(parametersRead).toBe(false);
  });

  it('returns a current versioned, private read model and strips server-only additions', async () => {
    const basic = {
      draftId,
      revision: 4,
      version: '1.0.0',
      displayName: 'Snow',
      summary: 'A package',
      tags: ['story'],
      updatedAt: '2030-01-01T00:00:00.000Z',
    };
    mocks.readBasic.mockResolvedValue({ ...basic, sameVersionAddition: true });
    const request = new Request(`${origin}/workshop/api/drafts/${draftId}/basic`);

    const response = await workshopAuthoringSectionReadHandlers.getBasic(
      request,
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: basic });
  });

  it('forwards a validated page query to the admin-scoped reader', async () => {
    const adminActor = { ...actor, roles: ['admin'] };
    mocks.withReadOnlyActor.mockImplementationOnce(async (_request, callback) => ({
      actor: adminActor,
      result: await callback(adminActor, undefined),
    }));
    const query = 'ownership=others&query=Snow&type=mod&stage=draft&sort=name&stat=owned&offset=40&limit=20';
    const expectedQuery: WorkshopAuthoringDashboardQueryV1 = {
      ownership: 'others', query: 'Snow', type: 'mod', stage: 'draft', sort: 'name', stat: 'owned', offset: 40, limit: 20,
    };
    mocks.readDashboardPage.mockImplementation(async (_transaction, _actor, query: WorkshopAuthoringDashboardQueryV1) => (
      createUnprovisionedAuthoringDashboardPage(query)
    ));

    const response = await getWorkshopAuthoringDashboardPage(
      new Request(`${origin}/workshop/api/authoring/dashboard/packages?${query}`),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toMatchObject({ data: { query: expectedQuery } });
  });

  it('rejects invalid queries and delegates non-admin scope denial to the reader', async () => {
    const invalid = await getWorkshopAuthoringDashboardPage(
      new Request(`${origin}/workshop/api/authoring/dashboard/packages?offset=-1`),
    );
    expect(invalid.status).toBe(400);
    mocks.readDashboardPage.mockRejectedValueOnce(
      new WorkshopIdentityError('FORBIDDEN', 'admin required'),
    );
    const forbidden = await getWorkshopAuthoringDashboardPage(
      new Request(`${origin}/workshop/api/authoring/dashboard/packages?ownership=others`),
    );
    expect(forbidden.status).toBe(403);
  });

  it('forbids an authenticated session without an active profile from reading others', async () => {
    mocks.withReadOnlyActor.mockResolvedValueOnce(null);
    mocks.hasSession.mockResolvedValueOnce(true);
    const response = await getWorkshopAuthoringDashboardPage(
      new Request(`${origin}/workshop/api/authoring/dashboard/packages?ownership=others`),
    );
    expect(response.status).toBe(403);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'FORBIDDEN' } });
  });

  it('uses the same hidden 404 for missing and unauthorized Draft sections', async () => {
    mocks.readBasic.mockResolvedValue(null);

    const response = await workshopAuthoringSectionReadHandlers.getBasic(
      new Request(`${origin}/workshop/api/drafts/${draftId}/basic`),
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain(draftId);
  });

  it('accepts only one nonnegative validation offset query', async () => {
    mocks.readValidationFindings.mockResolvedValue(null);

    const valid = await getWorkshopAuthoringValidationFindings(
      new Request(
        `${origin}/workshop/api/drafts/${draftId}/validation-findings?offset=100`,
      ),
      Promise.resolve({ draftId }),
    );
    const repeated = await getWorkshopAuthoringValidationFindings(
      new Request(
        `${origin}/workshop/api/drafts/${draftId}/validation-findings?offset=0&offset=1`,
      ),
      Promise.resolve({ draftId }),
    );
    const unknown = await getWorkshopAuthoringValidationFindings(
      new Request(
        `${origin}/workshop/api/drafts/${draftId}/validation-findings?page=1`,
      ),
      Promise.resolve({ draftId }),
    );

    expect(valid.status).toBe(404);
    expect(repeated.status).toBe(400);
    expect(unknown.status).toBe(400);
  });

  it('distinguishes an authenticated unprovisioned author from a signed-out browser', async () => {
    mocks.withReadOnlyActor.mockResolvedValue(null);
    mocks.hasSession.mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const dashboardRequest = () => new Request(
      `${origin}/workshop/api/authoring/dashboard`,
    );

    const authenticatedResponse = await getWorkshopAuthoringDashboard(
      dashboardRequest(),
    );
    const signedOutResponse = await getWorkshopAuthoringDashboard(
      dashboardRequest(),
    );

    expect(authenticatedResponse.status).toBe(200);
    await expect(authenticatedResponse.json()).resolves.toMatchObject({
      schemaVersion: 1,
      data: {
        packages: [],
        permissions: { canCreateMod: true, canCreateDlc: false },
      },
    });
    expect(signedOutResponse.status).toBe(401);
  });
});
