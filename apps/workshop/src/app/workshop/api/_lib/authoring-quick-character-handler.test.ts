import { describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError, type CreatedPackageDraft } from '@/modules/authoring/domain/contracts';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@/platform/database/contract';

import { createWorkshopQuickCharacterHttpHandler } from './authoring-quick-character-handler';

const origin = 'https://daoyuan.example';
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: origin };
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const created: CreatedPackageDraft = {
  packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
  packageId: `mod:${actor.publisherId}.character_test`,
  workItemId: '01890d57-02d8-7cc1-98a1-123456789abd',
  draftId: '01890d57-02d8-7cc1-98a1-123456789abe',
  revision: 0,
};
const body = {
  schemaVersion: 1,
  data: { clientRequestId: '01890d57-02d8-7cc1-98a1-123456789abf', characterName: '白雪' },
};

function request(data: unknown = body, requestOrigin = origin) {
  return new Request(`${origin}/workshop/api/authoring/characters`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: requestOrigin },
    body: JSON.stringify(data),
  });
}

function identity(error?: unknown): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    async withMutationActor<Result>() {
      if (error) throw error;
      return { actor, created: false, lookupKeyRotated: false, result: created as Result };
    },
  };
}

describe('quick character creation HTTP boundary', () => {
  it('uses the existing creation response envelope and disables caching', async () => {
    const handler = createWorkshopQuickCharacterHttpHandler({ requestIdentity: identity(), environment });
    const response = await handler(request());
    expect(response.status).toBe(201);
    expect(response.headers.get('cache-control')).toContain('no-store');
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: created });
  });

  it('fails closed for disabled zones, cross-origin mutations and invalid names', async () => {
    const disabled = createWorkshopQuickCharacterHttpHandler({
      requestIdentity: identity(), environment: { ...environment, DAOYUAN_WORKSHOP_ZONE_ENABLED: 'TRUE' },
    });
    const handler = createWorkshopQuickCharacterHttpHandler({ requestIdentity: identity(), environment });
    expect((await disabled(request())).status).toBe(404);
    expect((await handler(request(body, 'https://foreign.example'))).status).toBe(403);
    expect((await handler(request({ ...body, data: { ...body.data, characterName: '' } }))).status).toBe(400);
  });

  it('returns the stable conflict code for a reused creation request', async () => {
    const handler = createWorkshopQuickCharacterHttpHandler({
      requestIdentity: identity(new WorkshopAuthoringError('CREATE_REQUEST_CONFLICT', 'conflict')),
      environment,
    });
    const response = await handler(request());
    expect(response.status).toBe(409);
    await expect(response.json()).resolves.toMatchObject({ data: { code: 'CREATE_REQUEST_CONFLICT' } });
  });
});
