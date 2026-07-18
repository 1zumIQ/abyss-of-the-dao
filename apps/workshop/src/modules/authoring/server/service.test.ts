import { describe, expect, it, jest } from '@jest/globals';

import {
  createBlankAuthoringDraft,
  WorkshopAuthoringError,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';

import type { WorkshopAuthoringPersistence } from './persistence';
import { createWorkshopAuthoringService } from './service';

const ids = [
  '01890d57-02d8-7cc1-98a1-123456789abc',
  '01890d57-02d8-7cc1-98a1-123456789abd',
  '01890d57-02d8-7cc1-98a1-123456789abe',
] as const;
const publisherId = `pub_v1_${'a'.repeat(32)}`;
const actor: WorkshopActor = {
  profileId: ids[0],
  publisherId,
  status: 'active',
  roles: [],
};
const admin: WorkshopActor = { ...actor, roles: ['admin'] };
const transaction = Object.freeze({ kind: 'transaction' });
const createCommand = {
  schemaVersion: 1,
  data: { displayName: 'Snow', slug: 'snow' },
};

function persistenceWith(
  overrides: Partial<WorkshopAuthoringPersistence<typeof transaction>> = {},
): WorkshopAuthoringPersistence<typeof transaction> {
  return {
    createPackageDraft: jest.fn<
      WorkshopAuthoringPersistence<typeof transaction>['createPackageDraft']
    >(async (_transaction, record) => ({
        ok: true as const,
        value: {
          packageRecordId: record.packageRecordId,
          packageId: record.type === 'mod'
            ? `mod:${record.actor.publisherId}.snow`
            : 'dlc:daoyuan.snow',
          workItemId: record.workItemId,
          draftId: record.draftId,
          revision: 0 as const,
        },
      })),
    getDraft: jest.fn<WorkshopAuthoringPersistence<typeof transaction>['getDraft']>(
      async () => ({ ok: false as const, code: 'DRAFT_NOT_FOUND' as const }),
    ),
    listPackages: jest.fn<
      WorkshopAuthoringPersistence<typeof transaction>['listPackages']
    >(async () => ({ ok: true as const, value: [] })),
    saveDraft: jest.fn<WorkshopAuthoringPersistence<typeof transaction>['saveDraft']>(
      async (_transaction, record) => ({
        ok: true as const,
        value: {
          draftId: record.draftId,
          revision: record.expectedRevision + 1,
          changed: true,
          payloadBytes: 512,
        },
      }),
    ),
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
    mutateAsset: jest.fn<WorkshopAuthoringPersistence<typeof transaction>['mutateAsset']>(
      async () => ({ ok: false as const, code: 'ASSET_NOT_FOUND' as const }),
    ),
    deleteUnpublishedPackage: jest.fn<
      WorkshopAuthoringPersistence<typeof transaction>['deleteUnpublishedPackage']
    >(async (_transaction, record) => ({
        ok: true as const,
        value: {
          packageRecordId: record.packageRecordId,
          releasedSlug: true,
          reclaimedDraftBytes: 128,
        },
      })),
    ...overrides,
  };
}

describe('Workshop authoring service', () => {
  it('derives MOD ownership and a blank Draft from the actor and author fields', async () => {
    const persistence = persistenceWith();
    const generateId = jest.fn<() => string>()
      .mockReturnValueOnce(ids[0])
      .mockReturnValueOnce(ids[1])
      .mockReturnValueOnce(ids[2]);
    const service = createWorkshopAuthoringService(persistence, generateId);

    await expect(service.createMod(actor, transaction, createCommand)).resolves.toMatchObject({
      packageRecordId: ids[0],
      workItemId: ids[1],
      draftId: ids[2],
      revision: 0,
    });
    expect(persistence.createPackageDraft).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({
        actor,
        type: 'mod',
        slug: 'snow',
        encodedDraft: expect.objectContaining({
          envelope: {
            schemaVersion: 1,
            data: expect.objectContaining({ displayName: 'Snow', version: '1.0.0' }),
          },
          contentHash: expect.stringMatching(/^[0-9a-f]{64}$/),
          payloadBytes: expect.any(Number),
        }),
      }),
    );
  });

  it('requires current admin capability for the separate DLC command', async () => {
    const persistence = persistenceWith();
    const service = createWorkshopAuthoringService(persistence, () => ids[0]);

    await expect(service.createDlc(actor, transaction, createCommand)).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    expect(persistence.createPackageDraft).not.toHaveBeenCalled();

    await expect(service.createDlc(admin, transaction, createCommand)).resolves.toMatchObject({
      packageId: 'dlc:daoyuan.snow',
    });
  });

  it('maps stable persistence failures without exposing database errors', async () => {
    const persistence = persistenceWith({
      saveDraft: jest.fn(async () => ({
        ok: false as const,
        code: 'DRAFT_REVISION_CONFLICT' as const,
      })),
    });
    const service = createWorkshopAuthoringService(persistence);

    await expect(service.saveDraft(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 3,
        draft: {
          version: '1.0.0',
          displayName: 'Snow',
          summary: '',
          dependencies: {},
          conflicts: {},
          entries: {},
          ordering: { worldbookOrder: [], regexOrder: [], styleOrder: [] },
          readme: null,
          styles: {},
          assets: {},
        },
      },
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringError',
      code: 'DRAFT_REVISION_CONFLICT',
    } satisfies Partial<WorkshopAuthoringError>);
  });

  it('rejects unknown actor-owned fields before persistence', async () => {
    const persistence = persistenceWith();
    const service = createWorkshopAuthoringService(persistence);

    await expect(service.createMod(actor, transaction, {
      schemaVersion: 1,
      data: {
        displayName: 'Snow',
        slug: 'snow',
        publisherId,
      },
    })).rejects.toBeDefined();
    expect(persistence.createPackageDraft).not.toHaveBeenCalled();
  });

  it('creates platform entry identity inside the trusted Draft mutation', async () => {
    const persistence = persistenceWith();
    const service = createWorkshopAuthoringService(persistence, () => ids[0]);

    await expect(service.createEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    })).resolves.toMatchObject({
      entryId: `entry_${ids[0]}`,
      revision: 1,
    });
  });

  it('binds prepared asset references and the current actor to one persistence mutation', async () => {
    const assetId = `asset_${ids[0]}`;
    const references = {
      sourcePath: 'assets/snow.webp',
      readme: '![snow](./assets/portraits/snow.webp)',
      styles: { 'assets/theme.css': '.hero { background: url(./portraits/snow.webp); }' },
    };
    const mutateAsset = jest.fn<WorkshopAuthoringPersistence<typeof transaction>['mutateAsset']>(
      async (_transaction, record) => ({
        ok: true,
        value: {
          draftId: record.draftId,
          assetId: record.assetId,
          path: record.operation.kind === 'rename' ? record.operation.path : 'assets/snow.webp',
          revision: record.expectedRevision + 1,
          changed: true,
          payloadBytes: 640,
        },
      }),
    );
    const service = createWorkshopAuthoringService(persistenceWith({ mutateAsset }));
    const command = {
      schemaVersion: 1,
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

    await expect(service.renameAsset({ ...actor, status: 'banned' }, transaction, command, references))
      .rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(mutateAsset).toHaveBeenCalledTimes(1);
  });
});
