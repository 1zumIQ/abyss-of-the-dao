import { describe, expect, it, vi } from 'vitest';

import { createBlankAuthoringDraft } from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';

import type { WorkshopAuthoringPersistence } from './persistence';
import { createWorkshopAuthoringService } from './service';

const ids = [
  '01890d57-02d8-7cc1-98a1-123456789abc',
  '01890d57-02d8-7cc1-98a1-123456789abd',
  '01890d57-02d8-7cc1-98a1-123456789abe',
] as const;
const clientRequestId = '01890d57-02d8-7cc1-98a1-123456789ab8';
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId: ids[0],
  publisherId,
  status: 'active',
  roles: [],
};
const admin: WorkshopActor = { ...actor, roles: ['admin'] };
const transaction = Object.freeze({ kind: 'transaction' });

function persistenceWith(
  overrides: Partial<WorkshopAuthoringPersistence<typeof transaction>> = {},
): WorkshopAuthoringPersistence<typeof transaction> {
  return {
    createNextVersionDraft: vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['createNextVersionDraft']
    >(async (_transaction, record) => ({
      ok: true as const,
      value: {
        packageRecordId: record.packageRecordId,
        packageId: `mod:${record.actor.publisherId}.snow`,
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0 as const,
        baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
        baseVersion: '1.2.3',
      },
    })),
    async mutateDraft(_transaction, record) {
      const mutation = record.reduce(createBlankAuthoringDraft('Snow'));
      return {
        ok: true as const,
        value: {
          savedDraft: {
            draftId: record.draftId,
            revision: record.expectedRevision + 1,
            changed: true,
            payloadBytes: 512,
          },
          result: mutation.result,
        },
      };
    },
    mutateAsset: vi.fn<WorkshopAuthoringPersistence<typeof transaction>['mutateAsset']>(
      async () => ({ ok: false as const, code: 'ASSET_NOT_FOUND' as const }),
    ),
    schedulePrivateImageGcHandoffs: vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['schedulePrivateImageGcHandoffs']
    >(async (_transaction, records) => records.map(record => record.outboxId)),
    deleteUnpublishedPackage: vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['deleteUnpublishedPackage']
    >(async (_transaction, record) => ({
      ok: true as const,
      value: {
        response: {
          packageRecordId: record.packageRecordId,
          releasedSlug: true,
          reclaimedDraftBytes: 128,
          cleanupBatchIds: [],
        },
        cleanupOutboxId: null,
        gcHandoffs: [],
      },
    })),
    ...overrides,
  };
}

describe('Workshop authoring service', () => {
  it('creates a next-version Draft from a server-selected release lineage', async () => {
    const createNextVersionDraft = vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['createNextVersionDraft']
    >(async (_transaction, record) => ({
      ok: true,
      value: {
        packageRecordId: record.packageRecordId,
        packageId: `mod:${actor.publisherId}.snow`,
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0,
        baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
        baseVersion: '1.2.3',
      },
    }));
    const generateId = vi.fn<() => string>()
      .mockReturnValueOnce(ids[1])
      .mockReturnValueOnce(ids[2]);
    const service = createWorkshopAuthoringService(
      persistenceWith({ createNextVersionDraft }),
      generateId,
    );

    await expect(service.createNextVersionDraft(actor, transaction, {
      schemaVersion: 1,
      data: { clientRequestId, packageRecordId: ids[0] },
    })).resolves.toMatchObject({
      packageRecordId: ids[0],
      workItemId: ids[1],
      draftId: ids[2],
      baseVersion: '1.2.3',
    });
    expect(createNextVersionDraft).toHaveBeenCalledWith(transaction, {
      actor,
      packageRecordId: ids[0],
      clientRequestId,
      creationCommandHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      workItemId: ids[1],
      draftId: ids[2],
    });
  });

  it('allows current admins through the DLC next-version capability gate', async () => {
    const createNextVersionDraft = vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['createNextVersionDraft']
    >(async (_transaction, record) => ({
      ok: true,
      value: {
        packageRecordId: record.packageRecordId,
        packageId: 'dlc:daoyuan.snow',
        workItemId: record.workItemId,
        draftId: record.draftId,
        revision: 0,
        baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
        baseVersion: '1.2.3',
      },
    }));
    const generateId = vi.fn<() => string>()
      .mockReturnValueOnce(ids[1])
      .mockReturnValueOnce(ids[2]);
    const service = createWorkshopAuthoringService(
      persistenceWith({ createNextVersionDraft }),
      generateId,
    );

    await expect(service.createNextVersionDraft(admin, transaction, {
      schemaVersion: 1,
      data: { clientRequestId, packageRecordId: ids[0] },
    })).resolves.toMatchObject({ packageId: 'dlc:daoyuan.snow' });
    expect(createNextVersionDraft).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ actor: admin }),
    );
  });

  it('prepares a durable cleanup handoff identity before hard-deleting a package', async () => {
    const deleteUnpublishedPackage = vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['deleteUnpublishedPackage']
    >(async (_transaction, record) => ({
      ok: true,
      value: {
        response: {
          packageRecordId: record.packageRecordId,
          releasedSlug: true,
          reclaimedDraftBytes: 256,
          cleanupBatchIds: [record.cleanupBatchId],
        },
        cleanupOutboxId: record.cleanupOutboxId,
        gcHandoffs: [],
      },
    }));
    const generatedIds = [ids[1], ids[2]][Symbol.iterator]();
    const service = createWorkshopAuthoringService(
      persistenceWith({ deleteUnpublishedPackage }),
      () => generatedIds.next().value!,
      () => new Date('2026-07-19T01:00:00.000Z'),
    );

    await expect(service.deleteUnpublishedPackage(actor, transaction, {
      schemaVersion: 1,
      data: { packageRecordId: ids[0] },
    })).resolves.toEqual({
      response: expect.objectContaining({ cleanupBatchIds: [ids[1]] }),
      cleanupOutboxIds: [ids[2]],
    });
    expect(deleteUnpublishedPackage).toHaveBeenCalledWith(transaction, {
      actor,
      packageRecordId: ids[0],
      cleanupBatchId: ids[1],
      cleanupOutboxId: ids[2],
      requestedAt: '2026-07-19T01:00:00.000Z',
    });
  });

  it('validates first relation targets through the trusted catalog before Draft mutation', async () => {
    const targetCalls: string[][] = [];
    const service = createWorkshopAuthoringService(
      persistenceWith(),
      undefined,
      undefined,
      {
        async areAvailableTargets(_transaction, targetIds) {
          targetCalls.push([...targetIds]);
          return true;
        },
      },
    );
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId: ids[2],
        expectedRevision: 0,
        dependencies: { 'dlc:daoyuan.snow': '^1.0.0' },
        conflicts: { 'mod:pub_v1_0123456789abcdef0123456789abcdef.storm': '*' },
      },
    };

    await expect(service.updateRelations(actor, transaction, command)).resolves
      .toMatchObject({ revision: 1 });
    expect(targetCalls).toEqual([[
      'dlc:daoyuan.snow',
      'mod:pub_v1_0123456789abcdef0123456789abcdef.storm',
    ]]);

    const unavailable = createWorkshopAuthoringService(
      persistenceWith(),
      undefined,
      undefined,
      { areAvailableTargets: async () => false },
    );
    await expect(unavailable.updateRelations(actor, transaction, command)).rejects
      .toMatchObject({ code: 'RELATION_TARGET_UNAVAILABLE' });
  });

  it('binds prepared asset references and the current actor to one persistence mutation', async () => {
    const assetId = `asset_${ids[0]}`;
    const references = {
      sourcePath: 'assets/snow.webp',
      entryContents: {},
      readme: '![snow](./assets/portraits/snow.webp)',
      styles: { 'assets/theme.css': '.hero { background: url(./portraits/snow.webp); }' },
    };
    const mutateAsset = vi.fn<WorkshopAuthoringPersistence<typeof transaction>['mutateAsset']>(
      async (_transaction, record) => ({
        ok: true,
        value: {
          draftId: record.draftId,
          assetId: record.assetId,
          path: record.operation.kind === 'rename'
            ? record.operation.path
            : 'assets/snow.webp',
          revision: record.expectedRevision + 1,
          changed: true,
          payloadBytes: 640,
          gcHandoffs: [],
        },
      }),
    );
    const service = createWorkshopAuthoringService(persistenceWith({ mutateAsset }));
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId: ids[2],
        assetId,
        expectedRevision: 3,
        path: 'assets/portraits/snow.webp',
      },
    };

    await expect(service.renameAsset(actor, transaction, command, references)).resolves
      .toMatchObject({ assetId, path: command.data.path, revision: 4 });
    expect(mutateAsset).toHaveBeenCalledWith(transaction, {
      actor,
      draftId: ids[2],
      assetId,
      expectedRevision: 3,
      references,
      operation: { kind: 'rename', path: command.data.path },
    });

    await expect(service.renameAsset(
      { ...actor, status: 'banned' },
      transaction,
      command,
      references,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(mutateAsset).toHaveBeenCalledTimes(1);
  });
});
