import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
  parseTavernJsonImport,
  workshopAuthoringCanonicalDocumentByteLength,
  WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES,
  WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES,
  WorkshopAuthoringError,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';

import type {
  MutateAuthoringDraftRecord,
  WorkshopAuthoringPersistence,
} from './persistence';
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

function exactUtf8Bytes(byteLength: number): string {
  const multibyteCharacters = Math.floor(byteLength / 3);
  return `${'界'.repeat(multibyteCharacters)}${'x'.repeat(byteLength % 3)}`;
}

function exactWorldbookEntry() {
  const created = createDraftEntry(
    createBlankAuthoringDraft('Snow'),
    { type: 'worldbook', label: 'Lore' },
    {
      entryId: () => `entry_${ids[0]}`,
      regexId: () => '01890d57-02d8-4cc1-98a1-123456789abf',
    },
  );
  const entry = created.draft.entries[`entry_${ids[0]}`];
  if (!entry || entry.type !== 'worldbook') {
    throw new Error('Expected a worldbook entry fixture');
  }
  const emptyBytes = workshopAuthoringCanonicalDocumentByteLength(entry);
  return {
    ...entry,
    content: {
      ...entry.content,
      worldbook: {
        ...entry.content.worldbook,
        content: 'x'.repeat(WORKSHOP_AUTHORING_ENTRY_SOURCE_MAX_BYTES - emptyBytes),
      },
    },
  };
}

function persistenceWith(
  overrides: Partial<WorkshopAuthoringPersistence<typeof transaction>> = {},
): WorkshopAuthoringPersistence<typeof transaction> {
  return {
    createPackageDraft: vi.fn<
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
    getDraft: vi.fn<WorkshopAuthoringPersistence<typeof transaction>['getDraft']>(
      async () => ({ ok: false as const, code: 'DRAFT_NOT_FOUND' as const }),
    ),
    listPackages: vi.fn<
      WorkshopAuthoringPersistence<typeof transaction>['listPackages']
    >(async () => ({ ok: true as const, value: [] })),
    saveDraft: vi.fn<WorkshopAuthoringPersistence<typeof transaction>['saveDraft']>(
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
  it('derives MOD ownership and a blank Draft from the actor and author fields', async () => {
    const persistence = persistenceWith();
    const generateId = vi.fn<() => string>()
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
      data: { packageRecordId: ids[0] },
    })).resolves.toMatchObject({
      packageRecordId: ids[0],
      workItemId: ids[1],
      draftId: ids[2],
      baseVersion: '1.2.3',
    });
    expect(createNextVersionDraft).toHaveBeenCalledWith(transaction, {
      actor,
      packageRecordId: ids[0],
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
      data: { packageRecordId: ids[0] },
    })).resolves.toMatchObject({ packageId: 'dlc:daoyuan.snow' });
    expect(createNextVersionDraft).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ actor: admin }),
    );
  });

  it('maps stable persistence failures without exposing database errors', async () => {
    const persistence = persistenceWith({
      saveDraft: vi.fn(async () => ({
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
      () => ids[2],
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

  it('strips unknown actor-owned fields before persistence', async () => {
    const persistence = persistenceWith();
    const service = createWorkshopAuthoringService(persistence);

    await expect(service.createMod(actor, transaction, {
      schemaVersion: 1,
      data: {
        displayName: 'Snow',
        slug: 'snow',
        publisherId: `pub_v1_${'b'.repeat(32)}`,
      },
    })).resolves.toMatchObject({
      packageId: `mod:${publisherId}.snow`,
    });
    expect(persistence.createPackageDraft).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ actor }),
    );
    expect(persistence.createPackageDraft).not.toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ publisherId: expect.anything() }),
    );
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

  it('imports every decoded Tavern candidate through one trusted Draft mutation', async () => {
    const preview = parseTavernJsonImport(JSON.stringify({
      entries: {
        7: { uid: 7, comment: 'North', content: 'Snow lore' },
      },
    }), { mode: 'append', existingEntries: [] });
    if (!preview.canImport) throw new Error('Expected valid Tavern fixture');
    let mutateDraftCalls = 0;
    async function mutateDraft<Result>(
      _transaction: typeof transaction,
      record: MutateAuthoringDraftRecord<Result>,
    ) {
      mutateDraftCalls += 1;
      const mutation = record.reduce(createBlankAuthoringDraft('Snow'));
      expect(mutation.identityDelta).toEqual({
        createdEntryIds: [`entry_${ids[0]}`],
        deletedEntryIds: [],
        createdAssetIds: [],
        deletedAssetIds: [],
      });
      expect(mutation.draft.entries[`entry_${ids[0]}`]).toMatchObject({
        type: 'worldbook',
        content: { worldbook: { id: 7, comment: 'North' } },
      });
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
    }
    const service = createWorkshopAuthoringService(
      persistenceWith({ mutateDraft }),
      () => ids[0],
    );

    await expect(service.importEntries(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 3,
        mode: 'append',
        entries: preview.entries,
      },
    })).resolves.toMatchObject({ draftId: ids[2], revision: 4 });
    expect(mutateDraftCalls).toBe(1);
  });

  it('applies section-scoped CAS mutations through the shared Draft transaction', async () => {
    const service = createWorkshopAuthoringService(persistenceWith());

    await expect(service.updateBasic(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 3,
        version: '1.1.0',
        displayName: 'Snowfall',
        summary: 'Summary',
      },
    })).resolves.toMatchObject({ draftId: ids[2], revision: 4 });
    await expect(service.updateReadme(actor, transaction, {
      schemaVersion: 1,
      data: { draftId: ids[2], expectedRevision: 4, readme: '# Snow\n' },
    })).resolves.toMatchObject({ revision: 5 });
    await expect(service.createStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 5,
        path: 'assets/theme.css',
        content: ':root {}',
      },
    })).resolves.toMatchObject({ revision: 6 });

  });

  it('enforces exact section limits after decoding and before persistence', async () => {
    const seeded = createDraftEntry(
      createBlankAuthoringDraft('Snow'),
      { type: 'worldbook', label: 'Lore' },
      {
        entryId: () => `entry_${ids[0]}`,
        regexId: () => '01890d57-02d8-4cc1-98a1-123456789abf',
      },
    );
    let persistedDraft = seeded.draft;
    let persistedRevision = 0;
    let mutationCount = 0;
    const service = createWorkshopAuthoringService(persistenceWith({
      async mutateDraft<Result>(
        _transaction: typeof transaction,
        record: MutateAuthoringDraftRecord<Result>,
      ) {
        mutationCount += 1;
        const mutation = record.reduce(persistedDraft);
        persistedDraft = mutation.draft;
        persistedRevision += 1;
        return {
          ok: true,
          value: {
            savedDraft: {
              draftId: record.draftId,
              revision: persistedRevision,
              changed: true,
              payloadBytes: 512,
            },
            result: mutation.result as Result,
          },
        };
      },
    }));
    const exactReadme = exactUtf8Bytes(WORKSHOP_AUTHORING_README_SOURCE_MAX_BYTES);
    const exactStyle = exactUtf8Bytes(WORKSHOP_AUTHORING_STYLE_SOURCE_MAX_BYTES);
    const exactEntry = exactWorldbookEntry();

    await expect(service.updateReadme(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 0,
        readme: exactReadme,
      },
    })).resolves.toMatchObject({ revision: 1 });
    await expect(service.createStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 1,
        path: 'assets/theme.css',
        content: exactStyle,
      },
    })).resolves.toMatchObject({ revision: 2 });
    await expect(service.updateStyle(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        expectedRevision: 2,
        path: 'assets/theme.css',
        content: exactStyle,
      },
    })).resolves.toMatchObject({ revision: 3 });
    await expect(service.updateEntry(actor, transaction, {
      schemaVersion: 1,
      data: {
        draftId: ids[2],
        entryId: `entry_${ids[0]}`,
        expectedRevision: 3,
        entry: exactEntry,
      },
    })).resolves.toMatchObject({ revision: 4 });
    expect(mutationCount).toBe(4);
    expect(persistedRevision).toBe(4);
    expect(persistedDraft).toMatchObject({
      readme: exactReadme,
      styles: { 'assets/theme.css': exactStyle },
      entries: { [`entry_${ids[0]}`]: exactEntry },
    });
    const persistedSnapshot = persistedDraft;

    const oversizedCommands = [
      () => service.updateReadme(actor, transaction, {
        schemaVersion: 1,
        data: {
          draftId: ids[2],
          expectedRevision: 4,
          readme: `${exactReadme}x`,
        },
      }),
      () => service.createStyle(actor, transaction, {
        schemaVersion: 1,
        data: {
          draftId: ids[2],
          expectedRevision: 4,
          path: 'assets/second.css',
          content: `${exactStyle}x`,
        },
      }),
      () => service.updateStyle(actor, transaction, {
        schemaVersion: 1,
        data: {
          draftId: ids[2],
          expectedRevision: 4,
          path: 'assets/theme.css',
          content: `${exactStyle}x`,
        },
      }),
      () => service.updateEntry(actor, transaction, {
        schemaVersion: 1,
        data: {
          draftId: ids[2],
          entryId: `entry_${ids[0]}`,
          expectedRevision: 4,
          entry: {
            ...exactEntry,
            content: {
              ...exactEntry.content,
              worldbook: {
                ...exactEntry.content.worldbook,
                content: `${exactEntry.content.worldbook.content}x`,
              },
            },
          },
        },
      }),
    ];

    for (const execute of oversizedCommands) {
      await expect(execute()).rejects.toMatchObject({
        code: 'AUTHORING_SECTION_TOO_LARGE',
      });
    }
    expect(mutationCount).toBe(4);
    expect(persistedRevision).toBe(4);
    expect(persistedDraft).toBe(persistedSnapshot);
  });

  it('validates first relation targets through the trusted catalog before Draft mutation', async () => {
    const targetCalls: string[][] = [];
    const service = createWorkshopAuthoringService(
      persistenceWith(),
      undefined,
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
      schemaVersion: 1,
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
