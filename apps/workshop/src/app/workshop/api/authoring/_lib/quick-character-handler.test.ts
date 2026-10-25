import { describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopQuickCharacterHttpHandler } from './quick-character-handler';

const origin = 'https://daoyuan.example';
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: origin };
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

function identity(error = new Error('Unexpected identity mutation')) {
  return {
    readActor: vi.fn(async () => null),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => { throw error; }),
  } satisfies WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
}

describe('quick character creation HTTP boundary', () => {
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
