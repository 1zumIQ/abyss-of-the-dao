import { beforeEach, describe, expect, it, vi } from 'vitest';

import { WorkshopAuthoringError } from '@daoyuan/editor/domain/contracts';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopProfileMutation } from '@daoyuan/workshop-governance/identity/server';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopRelationsMutationHttpHandlers } from './relations-mutation-handler';

const updateRelations = vi.hoisted(() => vi.fn<
  typeof import('@daoyuan/editor/authoring/server/relation-mutation').updateWorkshopDraftRelations
>());

vi.mock('@daoyuan/editor/authoring/server/relation-mutation', () => ({
  updateWorkshopDraftRelations: updateRelations,
}));

const origin = 'https://daoyuan.example';
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: origin };
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789aaa',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const saved = { draftId, revision: 3, changed: true, payloadBytes: 2_048 };
const relations = {
  expectedRevision: 2,
  dependencies: { 'dlc:daoyuan.snow': '^1.0.0' },
  conflicts: {},
};

function requestWith(data: unknown) {
  return new Request(`${origin}/workshop/api/drafts/${draftId}/relations`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json', Origin: origin, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify({ schemaVersion: 1, data }),
  });
}

function requestIdentity(): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => actor),
    withExistingActor: vi.fn(async () => null),
    async withMutationActor<Result>(
      _request: Request,
      mutation: WorkshopProfileMutation<WorkshopDatabaseTransaction, Result>,
    ) {
      const decision = await mutation(actor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return { actor, created: false, lookupKeyRotated: false, result: decision.value };
    },
  };
}

const handlers = () => createWorkshopRelationsMutationHttpHandlers({
  requestIdentity: requestIdentity(),
  environment,
});

beforeEach(() => {
  updateRelations.mockReset().mockResolvedValue(saved);
});

describe('Workshop relations mutation HTTP handler', () => {
  it('assembles relation CAS data from the path and body and returns the committed Draft', async () => {
    const response = await handlers().updateRelations(
      requestWith(relations), Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(200);
    await expect(response.json()).resolves.toEqual({ schemaVersion: 1, data: saved });
    expect(response.headers.get('Cache-Control')).toContain('no-store');
    expect(updateRelations).toHaveBeenCalledExactlyOnceWith(actor, transaction, {
      schemaVersion: 1,
      data: { ...relations, draftId },
    });
  });

  it('maps a stale write to 409 without exposing private detail', async () => {
    updateRelations.mockRejectedValueOnce(
      new WorkshopAuthoringError('DRAFT_REVISION_CONFLICT', 'private DB detail'),
    );

    const response = await handlers().updateRelations(
      requestWith(relations), Promise.resolve({ draftId }),
    );

    expect(response.status).toBe(409);
    await expect(response.text()).resolves.not.toContain('DB');
  });

  it('rejects an unknown route locator before mutation', async () => {
    const identity = requestIdentity();
    const mutation = vi.spyOn(identity, 'withMutationActor');
    const handler = createWorkshopRelationsMutationHttpHandlers({ requestIdentity: identity, environment });

    const response = await handler.updateRelations(
      requestWith(relations), Promise.resolve({ draftId, unexpected: 'value' }),
    );

    expect(response.status).toBe(404);
    expect(mutation).not.toHaveBeenCalled();
    expect(updateRelations).not.toHaveBeenCalled();
  });
});
