import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
} from '@daoyuan/editor/domain/blank-draft';
import {
  createDraftEntry,
} from '@daoyuan/editor/domain/entry-mutations';
import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@daoyuan/workshop-governance/identity/domain';
import type {
  WorkshopRequestIdentity,
} from '@daoyuan/workshop-governance/identity/server/request-actor';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  deleteWorkshopDraftAsset,
  mutateWorkshopDraftAsset,
  renameWorkshopDraftAsset,
} from './asset-mutations';
import {
  CurrentDraftSourceIntegrityError,
  type CurrentDraftSource,
} from './current-draft-source';

const mocks = vi.hoisted(() => ({
  readCurrentDraftSource: vi.fn(),
  persistDraftAssetMutation: vi.fn(),
  schedulePrivateImageGcHandoffs: vi.fn(),
}));

// The mocked operations are Effects; each mock's Promise becomes one step.
vi.mock('./current-draft-source', async (importOriginal) => {
  const { awaitPort } = await import('@daoyuan/effect-kit/ports');
  return {
    ...await importOriginal<typeof import('./current-draft-source')>(),
    readCurrentDraftSource: (...args: unknown[]) => awaitPort(mocks.readCurrentDraftSource(...args)),
  };
});
vi.mock('./drizzle-persistence', async () => {
  const { awaitPort } = await import('@daoyuan/effect-kit/ports');
  return {
    persistDraftAssetMutation: (...args: unknown[]) => awaitPort(mocks.persistDraftAssetMutation(...args)),
    schedulePrivateImageGcHandoffs: (...args: unknown[]) => awaitPort(mocks.schedulePrivateImageGcHandoffs(...args)),
  };
});

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'transaction' }) as unknown as WorkshopDatabaseTransaction;
const request = new Request('https://daoyuan.example/workshop/api/authoring');
const environment = Object.freeze({ DAOYUAN_ENVIRONMENT: 'preview' });

const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac0';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac2';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const blobId = `sha256:${'a'.repeat(64)}`;

function currentDraftSource(
  style = '.hero { background: url(./snow.webp); }',
  overrides: Partial<CurrentDraftSource> = {},
): CurrentDraftSource {
  const blank = createBlankAuthoringDraft('Snow');
  const created = createDraftEntry(blank, { type: 'worldbook', label: 'Snow lore' }, {
    entryId: () => entryId,
    regexId: () => '550e8400-e29b-41d4-a716-446655440000',
  });
  const entry = created.draft.entries[entryId];
  if (entry?.type !== 'worldbook') throw new TypeError('Expected Worldbook fixture');
  return {
    packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
    packageId: `mod:${actor.publisherId}.snow`,
    packageType: 'mod',
    ownerProfileId: actor.profileId,
    baseReleaseId: null,
    draftId,
    revision: 3,
    draft: {
      ...created.draft,
      readme: '![snow](./assets/snow.webp)',
      entries: {
        ...created.draft.entries,
        [entryId]: {
          ...entry,
          content: {
            ...entry.content,
            worldbook: {
              ...entry.content.worldbook,
              content: '![entry](./assets/snow.webp)',
            },
          },
        },
      },
      ordering: { ...created.draft.ordering, styleOrder: ['assets/theme.css'] },
      styles: { 'assets/theme.css': style },
      assets: {
        [assetId]: {
          label: 'Snow',
          path: 'assets/snow.webp',
          blobId,
          source: { kind: 'draft_private', privateObjectId, blobId },
        },
      },
    },
    ...overrides,
  };
}

function requestIdentityWith(
  existing = true,
  resolvedActor: WorkshopActor = actor,
): WorkshopRequestIdentity<WorkshopDatabaseTransaction> {
  return {
    readActor: vi.fn(async () => resolvedActor),
    async withExistingActor(_request, callback) {
      if (!existing) return null;
      return {
        actor: resolvedActor,
        created: false,
        lookupKeyRotated: false,
        result: await callback(resolvedActor, transaction),
      };
    },
    async withMutationActor(_request, mutation) {
      const decision = await mutation(resolvedActor, transaction);
      if (decision.status === 'rollback') throw decision.error;
      return {
        actor: resolvedActor,
        created: false,
        lookupKeyRotated: false,
        result: decision.value,
      };
    },
  };
}

const deleteCommand = {
  schemaVersion: 1 as const,
  data: { draftId, assetId, expectedRevision: 3 },
};
const unexpectedMutation = async (): Promise<never> => {
  throw new Error('Unexpected authoring mutation');
};

function readsCurrentDraft(
  read: () => Promise<CurrentDraftSource | null> = async () => {
    throw new Error('Unexpected current Draft read');
  },
) {
  return mocks.readCurrentDraftSource.mockReset().mockImplementation(read);
}

describe('Workshop Draft asset mutations', () => {
  it('rolls back lazy profile creation when the asset Draft is not visible', async () => {
    const readCurrentDraftSource = readsCurrentDraft(async () => null);
    await expect(mutateWorkshopDraftAsset(
      requestIdentityWith(false),
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
    expect(readCurrentDraftSource).toHaveBeenCalledWith(transaction, draftId);
  });

  it('preserves authentication and owner visibility before the asset AST read', async () => {
    const readCurrentDraftSource = readsCurrentDraft(async () => currentDraftSource(undefined, {
      ownerProfileId: '01890d57-02d8-7cc1-98a1-123456789add',
    }));
    const noSessionIdentity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      ...requestIdentityWith(false),
      async withMutationActor() {
        throw new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for Workshop mutations',
        );
      },
    };

    await expect(mutateWorkshopDraftAsset(
      noSessionIdentity,
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(readCurrentDraftSource).not.toHaveBeenCalled();

    await expect(mutateWorkshopDraftAsset(
      requestIdentityWith(),
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
  });

  it('maps current Draft storage integrity failures without opening the final mutation', async () => {
    let mutationCalls = 0;
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      ...requestIdentityWith(),
      async withMutationActor() {
        mutationCalls += 1;
        throw new Error('Unexpected final mutation');
      },
    };
    readsCurrentDraft(async () => {
      throw new CurrentDraftSourceIntegrityError();
    });

    await expect(mutateWorkshopDraftAsset(
      identity,
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    expect(mutationCalls).toBe(0);
  });

  it('prepares resource AST rewrites after the read transaction and before the CAS mutation', async () => {
    const events: string[] = [];
    const readCurrentDraftSource = readsCurrentDraft(async () => currentDraftSource());
    const mutate = vi.fn(async () => ({ revision: 4 }));
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      readActor: vi.fn(async () => actor),
      async withExistingActor(_request, callback) {
        events.push('read:enter');
        const result = await callback(actor, transaction);
        events.push('read:exit');
        return { actor, created: false, lookupKeyRotated: false, result };
      },
      async withMutationActor(_request, mutation) {
        events.push('mutation:enter');
        const decision = await mutation(actor, transaction);
        if (decision.status === 'rollback') throw decision.error;
        return {
          actor,
          created: false,
          lookupKeyRotated: false,
          result: decision.value,
        };
      },
    };

    const command = {
      schemaVersion: 1 as const,
      data: { draftId, assetId, expectedRevision: 3, path: 'assets/portraits/snow.webp' },
    };
    await expect(mutateWorkshopDraftAsset(
      identity,
      request,
      command,
      command.data.path,
      mutate,
      environment,
    )).resolves.toEqual({ revision: 4 });

    expect(events).toEqual(['read:enter', 'read:exit', 'mutation:enter']);
    expect(readCurrentDraftSource).toHaveBeenCalledWith(transaction, draftId);
    expect(mutate).toHaveBeenCalledWith(
      actor,
      transaction,
      command,
      expect.objectContaining({
        sourcePath: 'assets/snow.webp',
        entryContents: {
          [entryId]: expect.stringContaining('./assets/portraits/snow.webp'),
        },
        readme: expect.stringContaining('./assets/portraits/snow.webp'),
        styles: { 'assets/theme.css': '.hero { background: url(./portraits/snow.webp); }' },
      }),
    );
  });

  it('rejects stale revisions and unsafe CSS before opening the final mutation', async () => {
    let mutationCalls = 0;
    const identity: WorkshopRequestIdentity<WorkshopDatabaseTransaction> = {
      ...requestIdentityWith(),
      async withMutationActor() {
        mutationCalls += 1;
        throw new Error('Unexpected final mutation');
      },
    };
    const readCurrentDraftSource = readsCurrentDraft(async () => currentDraftSource());

    await expect(mutateWorkshopDraftAsset(identity, request, {
      ...deleteCommand,
      data: { ...deleteCommand.data, expectedRevision: 2 },
    }, null, unexpectedMutation)).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    expect(mutationCalls).toBe(0);

    readCurrentDraftSource.mockResolvedValueOnce(currentDraftSource('.hero {'));
    await expect(mutateWorkshopDraftAsset(
      identity,
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'ASSET_REFERENCE_PARSE_FAILED' });
    expect(mutationCalls).toBe(0);
  });

  it('applies the banned-profile gate before the AST preflight read', async () => {
    const readCurrentDraftSource = readsCurrentDraft(async () => currentDraftSource());

    await expect(mutateWorkshopDraftAsset(
      requestIdentityWith(true, { ...actor, status: 'banned' }),
      request,
      deleteCommand,
      null,
      unexpectedMutation,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(readCurrentDraftSource).not.toHaveBeenCalled();
  });

  it('binds prepared asset references and the current actor to one persistence mutation', async () => {
    const references = {
      sourcePath: 'assets/snow.webp',
      entryContents: {},
      readme: '![snow](./assets/portraits/snow.webp)',
      styles: { 'assets/theme.css': '.hero { background: url(./portraits/snow.webp); }' },
    };
    mocks.persistDraftAssetMutation.mockReset().mockImplementation(async (_transaction, record) => ({
      ok: true,
      value: {
        draftId: record.draftId,
        assetId: record.assetId,
        path: record.operation.path,
        revision: record.expectedRevision + 1,
        changed: true,
        payloadBytes: 640,
        gcHandoffs: [],
      },
    }));
    const command = {
      schemaVersion: 1 as const,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/portraits/snow.webp',
      },
    };

    await expect(renameWorkshopDraftAsset(actor, transaction, command, references)).resolves
      .toMatchObject({ assetId, path: command.data.path, revision: 4 });
    expect(mocks.persistDraftAssetMutation).toHaveBeenCalledWith(transaction, {
      actor,
      draftId,
      assetId,
      expectedRevision: 3,
      references,
      operation: { kind: 'rename', path: command.data.path },
    });

    await expect(renameWorkshopDraftAsset(
      { ...actor, status: 'banned' },
      transaction,
      command,
      references,
    )).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(mocks.persistDraftAssetMutation).toHaveBeenCalledTimes(1);
  });

  it('schedules private image GC for a deleted asset under generated outbox identities', async () => {
    const gcHandoffs = [{ privateObjectId, availableAt: new Date('2026-07-19T01:00:00.000Z') }];
    const outboxId = '01890d57-02d8-7cc1-98a1-123456789ad2';
    const generateId = () => outboxId;
    mocks.persistDraftAssetMutation.mockReset().mockResolvedValue({
      ok: true,
      value: { draftId, assetId, revision: 4, changed: true, payloadBytes: 512, gcHandoffs },
    });
    mocks.schedulePrivateImageGcHandoffs.mockReset().mockResolvedValue([outboxId]);

    await expect(deleteWorkshopDraftAsset(actor, transaction, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, {
      sourcePath: 'assets/snow.webp',
      entryContents: {},
      readme: null,
      styles: {},
    }, generateId)).resolves.toEqual({
      response: { draftId, assetId, revision: 4, changed: true, payloadBytes: 512 },
      cleanupOutboxIds: [outboxId],
    });
    expect(mocks.persistDraftAssetMutation).toHaveBeenCalledWith(
      transaction,
      expect.objectContaining({ operation: { kind: 'delete' } }),
    );
    expect(mocks.schedulePrivateImageGcHandoffs).toHaveBeenCalledWith(
      transaction,
      gcHandoffs,
      generateId,
    );
  });
});
