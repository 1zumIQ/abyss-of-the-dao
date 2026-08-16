import { describe, expect, it, vi } from 'vitest';

import type { WorkshopAuthoringReadModelRequestService } from '@/modules/authoring/server';

import { createWorkshopAuthoringReadHttpHandlers } from './authoring-read-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({ DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' });
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const noSession = vi.fn(async () => false);

function serviceWith(
  overrides: Partial<WorkshopAuthoringReadModelRequestService> = {},
): WorkshopAuthoringReadModelRequestService {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected Workshop authoring read operation');
  };
  return {
    getDashboard: unused,
    getEditorShell: unused,
    getEditorPageBundle: unused,
    getEditorBasic: unused,
    getEditorRelations: unused,
    getEntryList: unused,
    getEntry: unused,
    getReadme: unused,
    getStyleList: unused,
    getStyle: unused,
    getAssets: unused,
    getValidationFindings: unused,
    ...overrides,
  };
}

describe('Workshop authoring read HTTP handlers', () => {
  it('checks the exact zone flag before parameters, identity, or database work', async () => {
    const getRequestService = vi.fn<() => WorkshopAuthoringReadModelRequestService>();
    const handlers = createWorkshopAuthoringReadHttpHandlers({
      getRequestService,
      hasSession: noSession,
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    let parametersRead = false;
    const lazyParameters = {
      then() {
        parametersRead = true;
        throw new Error('Disabled routes must not read dynamic parameters');
      },
    } as unknown as Promise<Readonly<{ draftId: string }>>;
    const response = await handlers.getBasic(
      new Request(`${origin}/workshop/api/drafts/${draftId}/basic`),
      lazyParameters,
    );

    expect(response.status).toBe(404);
    expect(parametersRead).toBe(false);
    expect(getRequestService).not.toHaveBeenCalled();
  });

  it('returns a current versioned, private read model and strips server-only root additions', async () => {
    const basic = {
      draftId,
      revision: 4,
      version: '1.0.0',
      displayName: 'Snow',
      summary: 'A package',
      updatedAt: '2030-01-01T00:00:00.000Z',
    };
    const serviceResult = { ...basic, sameVersionAddition: true };
    const getEditorBasic = vi.fn<
      WorkshopAuthoringReadModelRequestService['getEditorBasic']
    >(async () => serviceResult);
    const handlers = createWorkshopAuthoringReadHttpHandlers({
      getRequestService: () => serviceWith({ getEditorBasic }),
      hasSession: noSession,
      environment,
    });
    const request = new Request(`${origin}/workshop/api/drafts/${draftId}/basic`);

    const response = await handlers.getBasic(request, Promise.resolve({ draftId }));

    expect(response.status).toBe(200);
    expect(response.headers.get('cache-control')).toBe('private, no-store');
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: basic });
    expect(getEditorBasic).toHaveBeenCalledWith(request, draftId, environment);
  });

  it('uses the same hidden 404 for missing and unauthorized Draft sections', async () => {
    const getEditorBasic = vi.fn<
      WorkshopAuthoringReadModelRequestService['getEditorBasic']
    >(async () => null);
    const handlers = createWorkshopAuthoringReadHttpHandlers({
      getRequestService: () => serviceWith({ getEditorBasic }),
      hasSession: noSession,
      environment,
    });

    const response = await handlers.getBasic(
      new Request(`${origin}/workshop/api/drafts/${draftId}/basic`),
      Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(404);
    await expect(response.text()).resolves.not.toContain(draftId);
  });

  it('accepts only one nonnegative validation offset query', async () => {
    const getValidationFindings = vi.fn<
      WorkshopAuthoringReadModelRequestService['getValidationFindings']
    >(async () => null);
    const handlers = createWorkshopAuthoringReadHttpHandlers({
      getRequestService: () => serviceWith({ getValidationFindings }),
      hasSession: noSession,
      environment,
    });

    const valid = await handlers.getValidationFindings(
      new Request(`${origin}/workshop/api/drafts/${draftId}/validation-findings?offset=100`),
      Promise.resolve({ draftId }),
    );
    const repeated = await handlers.getValidationFindings(
      new Request(
        `${origin}/workshop/api/drafts/${draftId}/validation-findings?offset=0&offset=1`,
      ),
      Promise.resolve({ draftId }),
    );
    const unknown = await handlers.getValidationFindings(
      new Request(`${origin}/workshop/api/drafts/${draftId}/validation-findings?page=1`),
      Promise.resolve({ draftId }),
    );

    expect(valid.status).toBe(404);
    expect(repeated.status).toBe(400);
    expect(unknown.status).toBe(400);
    expect(getValidationFindings).toHaveBeenCalledTimes(1);
    expect(getValidationFindings.mock.calls[0]?.[1]).toEqual({ draftId, offset: 100 });
  });

  it('distinguishes an authenticated unprovisioned author from a signed-out browser', async () => {
    const getDashboard = vi.fn<
      WorkshopAuthoringReadModelRequestService['getDashboard']
    >(async () => null);
    const authenticated = createWorkshopAuthoringReadHttpHandlers({
      getRequestService: () => serviceWith({ getDashboard }),
      hasSession: vi.fn(async () => true),
      environment,
    });
    const signedOut = createWorkshopAuthoringReadHttpHandlers({
      getRequestService: () => serviceWith({ getDashboard }),
      hasSession: noSession,
      environment,
    });
    const dashboardRequest = () => new Request(
      `${origin}/workshop/api/authoring/dashboard`,
    );

    const authenticatedResponse = await authenticated.getDashboard(
      dashboardRequest(),
    );
    const signedOutResponse = await signedOut.getDashboard(dashboardRequest());

    expect(authenticatedResponse.status).toBe(200);
    await expect(authenticatedResponse.json()).resolves.toMatchObject({
      schemaVersion: 2,
      data: {
        packages: [],
        permissions: { canCreateMod: true, canCreateDlc: false },
      },
    });
    expect(signedOutResponse.status).toBe(401);
  });
});
