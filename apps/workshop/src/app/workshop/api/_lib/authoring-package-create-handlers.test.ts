import { describe, expect, it, vi } from 'vitest';

import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';

import { createWorkshopPackageCreateHttpHandlers } from './authoring-package-create-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789abf';

function request(body: unknown): Request {
  return new Request(`${origin}/workshop/api/authoring/mods`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      Origin: origin,
      'Sec-Fetch-Site': 'same-origin',
    },
    body: JSON.stringify(body),
  });
}

function requestIdentity(error = new Error('Unexpected identity mutation')) {
  return {
    readActor: vi.fn(async () => null),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => { throw error; }),
  } satisfies WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
}

describe('Workshop package-create HTTP handlers', () => {
  it('checks the exact zone flag before consuming the body or opening identity mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: identity,
      environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const currentRequest = request({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    });

    const response = await handlers.createMod(currentRequest);

    expect(response.status).toBe(404);
    expect(currentRequest.bodyUsed).toBe(false);
    expect(identity.withMutationActor).not.toHaveBeenCalled();
  });

  it('maps only the known package-slug constraint to the stable conflict response', async () => {
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: requestIdentity(Object.assign(new Error('unique conflict'), {
        code: '23505',
        constraint: 'workshop_packages_mod_owner_slug_unique',
      })),
      environment,
    });

    const response = await handlers.createMod(request({
      schemaVersion: 1,
      data: { clientRequestId, displayName: 'Snow', slug: 'snow' },
    }));

    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({
      data: { code: 'PACKAGE_SLUG_CONFLICT' },
    });
  });
});
