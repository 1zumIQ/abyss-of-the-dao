import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  withReadOnlyActor: vi.fn(),
  hasSession: vi.fn(),
  readDashboard: vi.fn(),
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
