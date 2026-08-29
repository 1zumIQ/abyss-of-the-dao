import { describe, expect, it, vi } from 'vitest';

import type { CreatedPackageDraft } from '@/modules/authoring/domain/contracts';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';

import { createWorkshopPackageCreateHttpHandlers } from './authoring-package-create-handlers';

const origin = 'https://daoyuan.example';
const environment = Object.freeze({
  DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
  PUBLIC_SITE_ORIGIN: origin,
});
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const created: CreatedPackageDraft = {
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
  packageId: `mod:${actor.publisherId}.snow`,
  workItemId: '01890d57-02d8-7cc1-98a1-123456789abd',
  draftId: '01890d57-02d8-7cc1-98a1-123456789abe',
  revision: 0,
};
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

function requestIdentity(
  result: CreatedPackageDraft = created,
  error?: unknown,
): WorkshopRequestIdentity<WorkshopDatabaseTransaction> & Readonly<{
  mutationCalls: () => number;
}> {
  let mutationCallCount = 0;
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    async withMutationActor<Result>() {
      mutationCallCount += 1;
      if (error) throw error;
      return {
        actor,
        created: false,
        lookupKeyRotated: false,
        result: result as Result,
      };
    },
    mutationCalls: () => mutationCallCount,
  };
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
    expect(identity.mutationCalls()).toBe(0);
  });

  it('returns the current package response from the identity-backed mutation', async () => {
    const identity = requestIdentity();
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: identity,
      environment,
    });

    const response = await handlers.createMod(request({
      schemaVersion: 1,
      additiveEnvelopeField: true,
      data: {
        clientRequestId,
        displayName: 'Snow',
        slug: 'snow',
        attemptedType: 'dlc',
      },
    }));

    expect(response.status).toBe(201);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: created });
    expect(identity.mutationCalls()).toBe(1);
  });

  it('maps only the known package-slug constraint to the stable conflict response', async () => {
    const handlers = createWorkshopPackageCreateHttpHandlers({
      requestIdentity: requestIdentity(created, Object.assign(new Error('unique conflict'), {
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
