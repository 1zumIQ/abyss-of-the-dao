import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
  createDraftEntry,
} from '@/modules/authoring/domain';
import {
  WorkshopIdentityError,
  type WorkshopActor,
} from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';

import {
  WorkshopAuthoringCurrentDraftSourceIntegrityError,
  type WorkshopAuthoringCurrentDraftSource,
  type WorkshopAuthoringCurrentDraftSourcePersistence,
} from './current-draft-source';
import { createWorkshopAuthoringRequestService } from './request-service';
import type { WorkshopAuthoringService } from './service';

const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = Object.freeze({ kind: 'transaction' });
const request = new Request('https://daoyuan.example/workshop/api/authoring');
const environment = Object.freeze({ DAOYUAN_ENVIRONMENT: 'preview' });

const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac0';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789ac2';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const blobId = `sha256:${'a'.repeat(64)}`;

function currentDraftSource(
  style = '.hero { background: url(./snow.webp); }',
  overrides: Partial<WorkshopAuthoringCurrentDraftSource> = {},
): WorkshopAuthoringCurrentDraftSource {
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

function currentDraftPersistenceWith(
  readCurrentDraftSource: WorkshopAuthoringCurrentDraftSourcePersistence<
    typeof transaction
  >['readCurrentDraftSource'] = async () => {
    throw new Error('Unexpected current Draft read');
  },
): WorkshopAuthoringCurrentDraftSourcePersistence<typeof transaction> {
  return { readCurrentDraftSource };
}

function serviceWith(
  overrides: Partial<WorkshopAuthoringService<typeof transaction>> = {},
): WorkshopAuthoringService<typeof transaction> {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authoring operation');
  };
  return {
    createNextVersionDraft: unused,
    updateRelations: unused,
    renameAsset: unused,
    deleteAsset: unused,
    deleteCover: unused,
    deleteUnpublishedPackage: unused,
    ...overrides,
  };
}

function requestIdentityWith(
  existing = true,
  resolvedActor: WorkshopActor = actor,
): WorkshopRequestIdentity<typeof transaction> {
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

describe('Workshop authoring request service', () => {
  it('defers the exact cleanup Outbox after commit without exposing it in the response', async () => {
    const outboxId = '01890d57-02d8-7cc1-98a1-123456789ad0';
    const response = {
      packageRecordId: actor.profileId,
      releasedSlug: true as const,
      reclaimedDraftBytes: 512,
      cleanupBatchIds: ['01890d57-02d8-7cc1-98a1-123456789ad1'],
    };
    const deleteUnpublishedPackage = vi.fn<
      WorkshopAuthoringService<typeof transaction>['deleteUnpublishedPackage']
    >(async () => ({ response, cleanupOutboxIds: [outboxId] }));
    let transactionReturned = false;
    const requestIdentity = requestIdentityWith();
    const postCommitIdentity: WorkshopRequestIdentity<typeof transaction> = {
      ...requestIdentity,
      async withMutationActor(currentRequest, mutation, currentEnvironment) {
        const outcome = await requestIdentity.withMutationActor(
          currentRequest,
          mutation,
          currentEnvironment,
        );
        transactionReturned = true;
        return outcome;
      },
    };
    const deferCleanupOutbox = vi.fn(() => {
      expect(transactionReturned).toBe(true);
    });
    const authoring = createWorkshopAuthoringRequestService(
      postCommitIdentity,
      serviceWith({ deleteUnpublishedPackage }),
      currentDraftPersistenceWith(),
      deferCleanupOutbox,
    );
    const command = {
      schemaVersion: 1 as const,
      data: { packageRecordId: actor.profileId },
    };

    const result = await authoring.deleteUnpublishedPackage(request, command, environment);
    expect(result).toEqual(response);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(outboxId, environment);
    expect(result).not.toHaveProperty('cleanupOutboxIds');
  });

  it('creates a next-version Draft with the authenticated mutation identity', async () => {
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({
        async createNextVersionDraft(currentActor, currentTransaction, command) {
          if (currentTransaction !== transaction) throw new Error('Expected identity transaction');
          return {
            packageRecordId: command.data.packageRecordId,
            packageId: `mod:${currentActor.publisherId}.snow`,
            workItemId: '01890d57-02d8-7cc1-98a1-123456789abe',
            draftId,
            revision: 0,
            baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
            baseVersion: '1.2.3',
          };
        },
      }),
      currentDraftPersistenceWith(),
    );

    await expect(authoring.createNextVersionDraft(request, {
      schemaVersion: 1,
      data: {
        clientRequestId: '01890d57-02d8-7cc1-98a1-123456789ab8',
        packageRecordId: actor.profileId,
      },
    }, environment)).resolves.toMatchObject({
      packageRecordId: actor.profileId,
      packageId: `mod:${actor.publisherId}.snow`,
      draftId,
      baseVersion: '1.2.3',
    });
  });

  it('rolls back lazy profile creation when the asset Draft is not visible', async () => {
    const readCurrentDraftSource = vi.fn(async () => null);
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(false),
      serviceWith(),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );
    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
    expect(readCurrentDraftSource).toHaveBeenCalledWith(transaction, draftId);
  });

  it('preserves authentication and owner visibility before the asset AST read', async () => {
    const readCurrentDraftSource = vi.fn(async () => currentDraftSource(undefined, {
      ownerProfileId: '01890d57-02d8-7cc1-98a1-123456789add',
    }));
    const noSessionIdentity: WorkshopRequestIdentity<typeof transaction> = {
      ...requestIdentityWith(false),
      async withMutationActor() {
        throw new WorkshopIdentityError(
          'AUTHENTICATION_REQUIRED',
          'A verified Discord session is required for Workshop mutations',
        );
      },
    };
    const noSession = createWorkshopAuthoringRequestService(
      noSessionIdentity,
      serviceWith(),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );

    await expect(noSession.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });
    expect(readCurrentDraftSource).not.toHaveBeenCalled();

    const wrongOwner = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith(),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );
    await expect(wrongOwner.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'DRAFT_NOT_FOUND' });
  });

  it('maps current Draft storage integrity failures without opening the final mutation', async () => {
    let mutationCalls = 0;
    const identity: WorkshopRequestIdentity<typeof transaction> = {
      ...requestIdentityWith(),
      async withMutationActor() {
        mutationCalls += 1;
        throw new Error('Unexpected final mutation');
      },
    };
    const authoring = createWorkshopAuthoringRequestService(
      identity,
      serviceWith(),
      currentDraftPersistenceWith(async () => {
        throw new WorkshopAuthoringCurrentDraftSourceIntegrityError();
      }),
    );

    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'DRAFT_DATA_INVALID' });
    expect(mutationCalls).toBe(0);
  });

  it('prepares resource AST rewrites after the read transaction and before the CAS mutation', async () => {
    const events: string[] = [];
    const readCurrentDraftSource = vi.fn(async () => currentDraftSource());
    const renameAsset = vi.fn<WorkshopAuthoringService<typeof transaction>['renameAsset']>(
      async () => ({
        draftId,
        assetId,
        path: 'assets/portraits/snow.webp',
        revision: 4,
        changed: true,
        payloadBytes: 640,
      }),
    );
    const identity: WorkshopRequestIdentity<typeof transaction> = {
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
    const authoring = createWorkshopAuthoringRequestService(
      identity,
      serviceWith({ renameAsset }),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );

    await expect(authoring.renameAsset(request, {
      schemaVersion: 1,
      data: {
        draftId,
        assetId,
        expectedRevision: 3,
        path: 'assets/portraits/snow.webp',
      },
    })).resolves.toMatchObject({ revision: 4 });

    expect(events).toEqual(['read:enter', 'read:exit', 'mutation:enter']);
    expect(readCurrentDraftSource).toHaveBeenCalledWith(transaction, draftId);
    expect(renameAsset).toHaveBeenCalledWith(
      actor,
      transaction,
      expect.objectContaining({ data: expect.objectContaining({ assetId }) }),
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

  it('defers asset GC after the delete commits and returns only the browser DTO', async () => {
    const outboxId = '01890d57-02d8-7cc1-98a1-123456789ad2';
    const response = {
      draftId,
      assetId,
      revision: 4,
      changed: true,
      payloadBytes: 512,
    };
    const deleteAsset = vi.fn<WorkshopAuthoringService<typeof transaction>['deleteAsset']>(
      async () => ({ response, cleanupOutboxIds: [outboxId] }),
    );
    const deferCleanupOutbox = vi.fn();
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ deleteAsset }),
      currentDraftPersistenceWith(async () => currentDraftSource()),
      deferCleanupOutbox,
    );

    const result = await authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    }, environment);

    expect(result).toEqual(response);
    expect(result).not.toHaveProperty('cleanupOutboxIds');
    expect(deferCleanupOutbox).toHaveBeenCalledWith(outboxId, environment);
  });

  it('rejects stale revisions and unsafe CSS before opening the final mutation', async () => {
    let mutationCalls = 0;
    const identity: WorkshopRequestIdentity<typeof transaction> = {
      ...requestIdentityWith(),
      async withMutationActor() {
        mutationCalls += 1;
        throw new Error('Unexpected final mutation');
      },
    };
    const readCurrentDraftSource = vi.fn(async () => currentDraftSource());
    const authoring = createWorkshopAuthoringRequestService(
      identity,
      serviceWith(),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );

    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 2 },
    })).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    expect(mutationCalls).toBe(0);

    readCurrentDraftSource.mockResolvedValueOnce(currentDraftSource('.hero {'));
    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'ASSET_REFERENCE_PARSE_FAILED' });
    expect(mutationCalls).toBe(0);
  });

  it('applies the banned-profile gate before the AST preflight read', async () => {
    const readCurrentDraftSource = vi.fn(async () => currentDraftSource());
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(true, { ...actor, status: 'banned' }),
      serviceWith(),
      currentDraftPersistenceWith(readCurrentDraftSource),
    );

    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(readCurrentDraftSource).not.toHaveBeenCalled();
  });
});
