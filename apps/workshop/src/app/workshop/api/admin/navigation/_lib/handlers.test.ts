import { describe, expect, it, vi } from 'vitest';

import { WorkshopIdentityError } from '@daoyuan/workshop-governance/identity/domain';

import { expectPrivateNoStore } from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopAdministrationNavigationHttpHandlers } from './handlers';

const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true' };
const url = 'https://daoyuan.example/workshop/api/admin/navigation';
const view = {
  access: 'reviewer' as const,
  destinations: ['review' as const, 'packages' as const, 'wiki' as const],
  counts: { pendingReviews: 4, stalledCleanup: null, failedWikiRuns: null },
};

describe('administration navigation GET', () => {
  it('returns the viewer navigation as a private no-store envelope', async () => {
    const readNavigation = vi.fn(async () => view);
    const handlers = createWorkshopAdministrationNavigationHttpHandlers({ environment, readNavigation });

    const response = await handlers.getNavigation(new Request(url));

    expect(response.status).toBe(200);
    expectPrivateNoStore(response);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: view });
    expect(readNavigation).toHaveBeenCalledWith(expect.any(Request), environment);
  });

  it('refuses a query or a disabled zone before reading', async () => {
    const readNavigation = vi.fn(async () => view);
    const handlers = createWorkshopAdministrationNavigationHttpHandlers({ environment, readNavigation });
    const disabled = createWorkshopAdministrationNavigationHttpHandlers({
      environment: { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'false' },
      readNavigation,
    });

    expect((await handlers.getNavigation(new Request(`${url}?section=review`))).status).toBe(400);
    expect((await disabled.getNavigation(new Request(url))).status).toBe(404);
    expect(readNavigation).not.toHaveBeenCalled();
  });

  it('asks a signed-out viewer to sign in', async () => {
    const handlers = createWorkshopAdministrationNavigationHttpHandlers({
      environment,
      readNavigation: vi.fn(async () => {
        throw new WorkshopIdentityError('AUTHENTICATION_REQUIRED', 'Sign in');
      }),
    });

    const response = await handlers.getNavigation(new Request(url));

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'AUTHENTICATION_REQUIRED' } });
  });
});
