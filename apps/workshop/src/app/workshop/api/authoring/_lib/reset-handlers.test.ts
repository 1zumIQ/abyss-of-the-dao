import { afterEach, expect, it, vi } from 'vitest';
import type { ResetDraftCommandV1 } from '@daoyuan/editor/authoring/domain/contracts';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopRequestIdentity } from '@daoyuan/workshop-governance/identity/server/request-actor';

import { createWorkshopDraftResetHandler } from './reset-handlers';

const operation = vi.hoisted(() => vi.fn());
vi.mock('@daoyuan/editor/authoring/server/reset-draft', () => ({ resetWorkshopDraftToRelease: operation }));
const draftId = '01890d57-02d8-7cc1-98a1-123456789abc';
const packageRecordId = '01890d57-02d8-7cc1-98a1-123456789abd';
const releaseId = '01890d57-02d8-7cc1-98a1-123456789abe';
const outboxId = '01890d57-02d8-7cc1-98a1-123456789abf';
const actor: WorkshopActor = { profileId: draftId, publisherId: `pub_v1_${'a'.repeat(32)}`, status: 'active', roles: ['admin'] };
const environment = { DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true', PUBLIC_SITE_ORIGIN: 'https://daoyuan.example' };

afterEach(() => vi.resetAllMocks());

it('binds the reset command and publishes cleanup only after a successful commit', async () => {
  const events: string[] = [];
  let failCommit = false;
  const transaction = {} as WorkshopDatabaseTransaction;
  const requestIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
    readActor: vi.fn(), withExistingActor: vi.fn(),
    async withMutationActor(_request, mutation) {
      const result = await mutation(actor, transaction);
      if (result.status === 'rollback') throw result.error;
      if (failCommit) throw new Error('Simulated transaction commit failure');
      events.push('commit');
      return { actor, created: false, lookupKeyRotated: false, result: result.value };
    },
  };
  operation.mockImplementation(async (_actor, _transaction, command: ResetDraftCommandV1) => ({ response: {
    draftId: command.data.draftId, packageRecordId: command.data.packageRecordId,
    releaseId: command.data.expectedReleaseId, revision: command.data.expectedRevision + 1,
    changed: true, payloadBytes: 1234,
  }, cleanupOutboxIds: [outboxId] }));
  const handler = createWorkshopDraftResetHandler({ requestIdentity, environment,
    deferCleanupOutbox: (id) => { events.push(`defer:${id}`); },
  });
  const data = { packageRecordId, expectedReleaseId: releaseId, expectedRevision: 4 };
  const request = (schemaVersion = 1) => new Request(`${environment.PUBLIC_SITE_ORIGIN}/workshop/api/drafts/${draftId}/reset`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', Origin: environment.PUBLIC_SITE_ORIGIN, 'Sec-Fetch-Site': 'same-origin' },
    body: JSON.stringify({ schemaVersion, data }),
  });
  const response = await handler(request(), Promise.resolve({ draftId }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual({ schemaVersion: 1, data: { draftId, packageRecordId, releaseId, revision: 5, changed: true, payloadBytes: 1234 } });
  expect(events).toEqual(['commit', `defer:${outboxId}`]);
  events.length = 0;
  expect((await handler(request(2), Promise.resolve({ draftId }))).status).toBe(400);
  expect(events).toEqual([]);
  failCommit = true;
  expect((await handler(request(), Promise.resolve({ draftId }))).status).toBe(503);
  expect(events).toEqual([]);
});
