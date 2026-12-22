import { describe, expect, it, vi } from 'vitest';

import type {
  WorkshopCleanupAdministrationPersistence,
} from './persistence';
import { createWorkshopCleanupAdministration } from './operations';
import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopCallerLockedRequestIdentity,
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';

type Transaction = Readonly<{ name: 'transaction' }>;

const transaction: Transaction = { name: 'transaction' };
const profileId = '019b1022-8a8e-7a86-96e8-3d458ac39601';
const uploadIntentId = '019b1022-8a8e-7a86-96e8-3d458ac39602';
const clientRequestId = '019b1022-8a8e-7a86-96e8-3d458ac39603';
const outboxId = '019b1022-8a8e-7a86-96e8-3d458ac39604';
const packageRecordId = '019b1022-8a8e-7a86-96e8-3d458ac39605';
const environment = Object.freeze({ DAOYUAN_ENVIRONMENT: 'preview' });

function actor(roles: WorkshopActor['roles']): WorkshopActor {
  return {
    profileId,
    publisherId: `pub_v1_${'a'.repeat(32)}`,
    status: 'active',
    roles: [...roles],
  };
}

function identity(
  currentActor: WorkshopActor,
  commit?: () => void,
): WorkshopRequestIdentity<Transaction> & WorkshopCallerLockedRequestIdentity<Transaction> {
  return {
    readActor: vi.fn(async () => currentActor),
    withExistingActor: vi.fn(async (_request, callback) => ({
      actor: currentActor,
      result: await callback(currentActor, transaction),
    })),
    withMutationActor: vi.fn(async () => {
      throw new Error('Cleanup must take the actor Profile lock itself');
    }),
    withCallerLockedMutationActor: vi.fn(async (_request, mutation) => {
      const decision = await mutation(currentActor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      commit?.();
      return {
        actor: currentActor,
        result: decision.value,
      };
    }),
  };
}

function persistence(): WorkshopCleanupAdministrationPersistence<Transaction> {
  return {
    listUploadCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listPrivateObjectCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listPublicationCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    listScriptReviewReportCleanup: vi.fn(async () => ({ items: [], nextCursor: null })),
    reprocessUploadCleanup: vi.fn(async () => ({
      data: { result: 'reprocessing_scheduled' as const, view: null },
      createdOutboxId: outboxId,
    })),
    reprocessPrivateObjectCleanup: vi.fn(async () => ({
      data: { result: 'already_scheduled' as const, view: null },
      createdOutboxId: null,
    })),
    reprocessPublicationCleanup: vi.fn(async () => ({
      data: { result: 'completed' as const, view: null },
      createdOutboxId: null,
    })),
    reprocessScriptReviewReportCleanup: vi.fn(async () => ({
      data: { result: 'reprocessing_scheduled' as const, view: null },
      createdOutboxId: outboxId,
    })),
  };
}

describe('Workshop cleanup administration request service', () => {
  it('keeps cleanup administration admin-only', async () => {
    const storage = persistence();
    const service = createWorkshopCleanupAdministration({
      identity: identity(actor(['moderator'])),
      persistence: storage,
      deferOutbox: vi.fn(),
    });
    await expect(service.listUploadCleanup(
      new Request('https://daoyuan.example/workshop/api/admin/uploads'),
      { cursor: null, limit: 30 },
      environment,
    )).rejects.toMatchObject({
      name: 'WorkshopIdentityError',
      code: 'FORBIDDEN',
    } satisfies Partial<WorkshopIdentityError>);
    expect(storage.listUploadCleanup).not.toHaveBeenCalled();
  });

  it('asks for sign-in without a session and forbids a verified operator without a Profile', async () => {
    const token = Buffer.alloc(32, 1).toString('base64url');
    const storage = persistence();
    const service = createWorkshopCleanupAdministration({
      identity: { ...identity(actor(['admin'])), withExistingActor: vi.fn(async () => null) },
      persistence: storage,
      deferOutbox: vi.fn(),
    });
    const list = (headers: Readonly<Record<string, string>>) => service.listUploadCleanup(
      new Request('https://daoyuan.example/workshop/api/admin/uploads', { headers }),
      { cursor: null, limit: 30 },
      {
        ...environment,
        DAOYUAN_WORKSHOP_ZONE_ENABLED: 'true',
        DAOYUAN_WORKSHOP_OPERATOR_PROFILE_ID: profileId,
        DAOYUAN_WORKSHOP_OPERATOR_TOKEN: token,
      },
    );
    await expect(list({ Authorization: 'Bearer wrong' })).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    await expect(list({ Authorization: `Bearer ${token}` })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(storage.listUploadCleanup).not.toHaveBeenCalled();
  });

  it('publishes only the exact newly-created Outbox after commit', async () => {
    const deferOutbox = vi.fn();
    const storage = persistence();
    const commitError = new Error('reprocess commit failed');
    let commitFails = true;
    const service = createWorkshopCleanupAdministration({
      identity: identity(actor(['admin']), () => {
        expect(deferOutbox).not.toHaveBeenCalled();
        if (commitFails) throw commitError;
      }),
      persistence: storage,
      generateOutboxId: () => outboxId,
      now: () => new Date('2026-08-16T04:00:00.000Z'),
      deferOutbox,
    });
    const reprocess = () => service.reprocessUploadCleanup(
      new Request('https://daoyuan.example/workshop/api/admin/uploads'),
      uploadIntentId,
      { schemaVersion: 1, data: { clientRequestId } },
      environment,
    );
    await expect(reprocess()).rejects.toBe(commitError);
    expect(deferOutbox).not.toHaveBeenCalled();
    commitFails = false;
    const outcome = await reprocess();
    expect(outcome).toEqual({
      created: true,
      data: { result: 'reprocessing_scheduled', view: null },
    });
    expect(storage.reprocessUploadCleanup).toHaveBeenCalledWith(
      transaction,
      uploadIntentId,
      expect.objectContaining({
        actor: expect.objectContaining({ profileId }),
        clientRequestId,
        outboxId,
        environment: 'preview',
        now: new Date('2026-08-16T04:00:00.000Z'),
      }),
    );
    expect(deferOutbox).toHaveBeenCalledWith(outboxId, environment);
    expect(outcome.data).not.toHaveProperty('outboxId');
  });

  it('schedules Script Review report recovery for the deleted package only', async () => {
    const deferOutbox = vi.fn();
    const storage = persistence();
    const service = createWorkshopCleanupAdministration({
      identity: identity(actor(['admin'])),
      persistence: storage,
      generateOutboxId: () => outboxId,
      deferOutbox,
    });
    const outcome = await service.reprocessScriptReviewReportCleanup(
      new Request('https://daoyuan.example/workshop/api/admin/script-review-report-cleanups'),
      packageRecordId,
      { schemaVersion: 1, data: { clientRequestId } },
      environment,
    );
    expect(outcome.created).toBe(true);
    expect(storage.reprocessScriptReviewReportCleanup).toHaveBeenCalledWith(
      transaction,
      packageRecordId,
      expect.objectContaining({ clientRequestId, outboxId, environment: 'preview' }),
    );
    expect(deferOutbox).toHaveBeenCalledWith(outboxId, environment);
  });

  it('does not publish a new handoff for an already scheduled item', async () => {
    const deferOutbox = vi.fn();
    const storage = persistence();
    const service = createWorkshopCleanupAdministration({
      identity: identity(actor(['admin'])),
      persistence: storage,
      deferOutbox,
    });
    const outcome = await service.reprocessPrivateObjectCleanup(
      new Request('https://daoyuan.example/workshop/api/admin/private-objects'),
      uploadIntentId,
      { schemaVersion: 1, data: { clientRequestId } },
      environment,
    );
    expect(outcome.created).toBe(false);
    expect(outcome.data.result).toBe('already_scheduled');
    expect(deferOutbox).not.toHaveBeenCalled();
  });
});
