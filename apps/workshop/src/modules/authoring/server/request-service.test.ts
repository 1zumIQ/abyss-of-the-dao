import { describe, expect, it, vi } from 'vitest';

import {
  createBlankAuthoringDraft,
  type LoadedAuthoringDraft,
} from '@/modules/authoring/domain';
import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';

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
const environment = Object.freeze({ VERCEL_ENV: 'preview' });

const draftId = '01890d57-02d8-7cc1-98a1-123456789abf';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789ac0';
const privateObjectId = '01890d57-02d8-7cc1-98a1-123456789ac1';
const blobId = `sha256:${'a'.repeat(64)}`;

function loadedDraft(style = '.hero { background: url(./snow.webp); }'): LoadedAuthoringDraft {
  const blank = createBlankAuthoringDraft('Snow');
  return {
    packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abc',
    packageId: `mod:${actor.publisherId}.snow`,
    packageType: 'mod',
    slug: 'snow',
    workItemId: '01890d57-02d8-7cc1-98a1-123456789abe',
    workItemStatus: 'draft',
    draftId,
    revision: 3,
    schemaVersion: 1,
    migrated: false,
    draft: {
      ...blank,
      readme: '![snow](./assets/snow.webp)',
      ordering: { ...blank.ordering, styleOrder: ['assets/theme.css'] },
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
    updatedAt: '2026-07-18T08:00:00.000Z',
  };
}

function serviceWith(
  overrides: Partial<WorkshopAuthoringService<typeof transaction>> = {},
): WorkshopAuthoringService<typeof transaction> {
  const unused = async (): Promise<never> => {
    throw new Error('Unexpected authoring operation');
  };
  return {
    createMod: unused,
    createDlc: unused,
    createNextVersionDraft: unused,
    getDraft: unused,
    listPackages: unused,
    saveDraft: unused,
    updateBasic: unused,
    updateRelations: unused,
    updateReadme: unused,
    createStyle: unused,
    updateStyle: unused,
    deleteStyle: unused,
    reorderStyles: unused,
    createEntry: unused,
    updateEntry: unused,
    convertEntry: unused,
    deleteEntry: unused,
    reorderEntries: unused,
    createPortraitVariant: unused,
    deletePortraitVariant: unused,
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
      deferCleanupOutbox,
    );
    const command = {
      schemaVersion: 1,
      data: { packageRecordId: actor.profileId },
    };

    const result = await authoring.deleteUnpublishedPackage(request, command, environment);
    expect(result).toEqual(response);
    expect(deferCleanupOutbox).toHaveBeenCalledWith(outboxId, environment);
    expect(result).not.toHaveProperty('cleanupOutboxIds');
  });

  it('runs mutations with the session-derived actor and identity transaction', async () => {
    const createMod = vi.fn<WorkshopAuthoringService<typeof transaction>['createMod']>(
      async () => ({
        packageRecordId: '01890d57-02d8-7cc1-98a1-123456789abd',
        packageId: `mod:${actor.publisherId}.snow`,
        workItemId: '01890d57-02d8-7cc1-98a1-123456789abe',
        draftId: '01890d57-02d8-7cc1-98a1-123456789abf',
        revision: 0,
      }),
    );
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createMod }),
    );
    const command = { schemaVersion: 1, data: { displayName: 'Snow', slug: 'snow' } };

    await expect(authoring.createMod(request, command, environment)).resolves.toMatchObject({
      revision: 0,
    });
    expect(createMod).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('creates next-version Drafts inside the identity mutation transaction', async () => {
    const createNextVersionDraft = vi.fn<
      WorkshopAuthoringService<typeof transaction>['createNextVersionDraft']
    >(async () => ({
      packageRecordId: actor.profileId,
      packageId: `mod:${actor.publisherId}.snow`,
      workItemId: '01890d57-02d8-7cc1-98a1-123456789abe',
      draftId,
      revision: 0,
      baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
      baseVersion: '1.2.3',
    }));
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createNextVersionDraft }),
    );
    const command = { schemaVersion: 1, data: { packageRecordId: actor.profileId } };

    await expect(authoring.createNextVersionDraft(request, command, environment)).resolves
      .toMatchObject({ baseVersion: '1.2.3' });
    expect(createNextVersionDraft).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('keeps authorized reads in the existing-profile transaction', async () => {
    const listPackages = vi.fn<
      WorkshopAuthoringService<typeof transaction>['listPackages']
    >(async () => []);
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ listPackages }),
    );
    const command = { schemaVersion: 1, data: {} };

    await expect(authoring.listPackages(request, command, environment)).resolves.toEqual([]);
    expect(listPackages).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('keeps narrow entry mutations inside the identity transaction', async () => {
    const createEntry = vi.fn<
      WorkshopAuthoringService<typeof transaction>['createEntry']
    >(async () => ({
      draftId: '01890d57-02d8-7cc1-98a1-123456789abd',
      entryId: 'entry_01890d57-02d8-7cc1-98a1-123456789abe',
      revision: 1,
      changed: true,
      payloadBytes: 512,
    }));
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createEntry }),
    );
    const command = {
      schemaVersion: 1,
      data: {
        draftId: '01890d57-02d8-7cc1-98a1-123456789abd',
        expectedRevision: 0,
        type: 'worldbook',
        label: 'Lore',
      },
    };

    await expect(authoring.createEntry(request, command, environment)).resolves.toMatchObject({
      revision: 1,
    });
    expect(createEntry).toHaveBeenCalledWith(actor, transaction, command);
  });

  it('returns an empty private worklist without creating a missing profile', async () => {
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(false),
      serviceWith(),
    );
    await expect(authoring.listPackages(request, {
      schemaVersion: 1,
      data: {},
    })).resolves.toEqual([]);
  });

  it('maps only known package slug constraints after transaction rollback', async () => {
    const createMod = vi.fn<WorkshopAuthoringService<typeof transaction>['createMod']>(
      async () => {
        throw Object.assign(new Error('unique conflict'), {
          code: '23505',
          constraint: 'workshop_packages_mod_owner_slug_unique',
        });
      },
    );
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(),
      serviceWith({ createMod }),
    );

    await expect(authoring.createMod(request, {
      schemaVersion: 1,
      data: { displayName: 'Snow', slug: 'snow' },
    })).rejects.toMatchObject({
      name: 'WorkshopAuthoringError',
      code: 'PACKAGE_SLUG_CONFLICT',
    });
  });

  it('prepares resource AST rewrites after the read transaction and before the CAS mutation', async () => {
    const events: string[] = [];
    const getDraft = vi.fn<WorkshopAuthoringService<typeof transaction>['getDraft']>(
      async () => loadedDraft(),
    );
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
      serviceWith({ getDraft, renameAsset }),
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
    expect(renameAsset).toHaveBeenCalledWith(
      actor,
      transaction,
      expect.objectContaining({ data: expect.objectContaining({ assetId }) }),
      expect.objectContaining({
        sourcePath: 'assets/snow.webp',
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
      serviceWith({ getDraft: async () => loadedDraft(), deleteAsset }),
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
    const getDraft = vi.fn<WorkshopAuthoringService<typeof transaction>['getDraft']>(
      async () => loadedDraft(),
    );
    const authoring = createWorkshopAuthoringRequestService(
      identity,
      serviceWith({ getDraft }),
    );

    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 2 },
    })).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
    expect(mutationCalls).toBe(0);

    getDraft.mockResolvedValueOnce(loadedDraft('.hero {'));
    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'ASSET_REFERENCE_PARSE_FAILED' });
    expect(mutationCalls).toBe(0);
  });

  it('applies the banned-profile gate before the AST preflight read', async () => {
    const getDraft = vi.fn<WorkshopAuthoringService<typeof transaction>['getDraft']>(
      async () => loadedDraft(),
    );
    const authoring = createWorkshopAuthoringRequestService(
      requestIdentityWith(true, { ...actor, status: 'banned' }),
      serviceWith({ getDraft }),
    );

    await expect(authoring.deleteAsset(request, {
      schemaVersion: 1,
      data: { draftId, assetId, expectedRevision: 3 },
    })).rejects.toMatchObject({ code: 'PROFILE_BANNED' });
    expect(getDraft).not.toHaveBeenCalled();
  });
});
