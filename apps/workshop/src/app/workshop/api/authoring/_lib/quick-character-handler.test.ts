import { describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import {
  crossSiteMutationHeaders,
  enabledWorkshopEnvironment as environment,
  expectRefusedBeforeInput,
  inexactZoneFlagEnvironment,
  jsonMutationRequest,
  type MutationHeaders,
} from '@/app/workshop/api/_lib/__tests__/handler-http';

import { createWorkshopQuickCharacterHttpHandler } from './quick-character-handler';

const body = {
  schemaVersion: 1,
  data: { clientRequestId: '01890d57-02d8-7cc1-98a1-123456789abf', characterName: '白雪' },
};

function request(data: unknown = body, headers: MutationHeaders = {}) {
  return jsonMutationRequest('/workshop/api/authoring/characters', data, { headers });
}

function identity(error = new Error('Unexpected identity mutation')) {
  return {
    readActor: vi.fn(async () => null),
    withExistingActor: vi.fn(async () => null),
    withMutationActor: vi.fn(async () => { throw error; }),
  } satisfies WorkshopRequestIdentity<WorkshopDatabaseTransaction>;
}

describe('quick character creation HTTP boundary', () => {
  it('fails closed before the body or identity unless the zone flag is exact', async () => {
    const requestIdentity = identity();
    const handler = createWorkshopQuickCharacterHttpHandler({
      requestIdentity, environment: { ...environment, ...inexactZoneFlagEnvironment },
    });
    const current = request();

    const response = await handler(current);

    await expectRefusedBeforeInput(response, { request: current }, 404, 'NOT_FOUND');
    expect(requestIdentity.withMutationActor).not.toHaveBeenCalled();
  });

  it.each(crossSiteMutationHeaders)('refuses %s before the body or identity', async (_label, headers) => {
    const requestIdentity = identity();
    const handler = createWorkshopQuickCharacterHttpHandler({ requestIdentity, environment });
    const current = request(body, headers);

    const response = await handler(current);

    await expectRefusedBeforeInput(response, { request: current }, 403, 'FORBIDDEN');
    expect(requestIdentity.withMutationActor).not.toHaveBeenCalled();
  });

  it('rejects an empty character name', async () => {
    const handler = createWorkshopQuickCharacterHttpHandler({ requestIdentity: identity(), environment });

    const response = await handler(request({ ...body, data: { ...body.data, characterName: '' } }));

    expect(response.status).toBe(400);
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
