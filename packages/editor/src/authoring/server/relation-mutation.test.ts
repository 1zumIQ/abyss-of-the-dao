import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createBlankAuthoringDraft } from '@daoyuan/editor/domain/blank-draft';
import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import { createWorkshopAuthoringRegistryRelationCatalog } from './registry-relation-catalog';
import { updateWorkshopDraftRelations } from './relation-mutation';
import * as Effect from 'effect/Effect';

const persistWorkshopDraftMutation = vi.hoisted(() => vi.fn<
  typeof import('./drizzle-draft-write').persistWorkshopDraftMutation
>());

vi.mock('./drizzle-draft-write', () => ({ persistWorkshopDraftMutation }));

const draftId = '01890d57-02d8-7cc1-98a1-123456789abe';
const actor: WorkshopActor = {
  profileId: '01890d57-02d8-7cc1-98a1-123456789abc',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: [],
};
const transaction = {} as WorkshopDatabaseTransaction;
const command = {
  schemaVersion: 1 as const,
  data: {
    draftId,
    expectedRevision: 0,
    dependencies: { 'mod:pub_v1_0123456789abcdef0123456789abcdef.storm': '*' },
    conflicts: { 'dlc:daoyuan.snow': '^1.0.0' },
  },
};

beforeEach(() => {
  persistWorkshopDraftMutation.mockReset().mockImplementation((_transaction, record) => Effect.sync(() => {
    const mutation = record.reduce(createBlankAuthoringDraft('Snow'));
    return {
      ok: true as const,
      value: {
        savedDraft: { draftId: record.draftId, revision: record.expectedRevision + 1, changed: true, payloadBytes: 512 },
        result: mutation.result,
      },
    };
  }));
});

describe('Workshop Draft relations mutation', () => {
  it('checks sorted relation targets through the trusted catalog before Draft mutation', async () => {
    const targetCalls: string[][] = [];

    await expect(updateWorkshopDraftRelations(actor, transaction, command, {
      relationCatalog: createWorkshopAuthoringRegistryRelationCatalog({
        async readAvailableTargetPackageIds(_transaction, targetIds) {
          targetCalls.push([...targetIds]);
          return targetIds;
        },
      }),
    })).resolves.toMatchObject({ revision: 1 });
    expect(targetCalls).toEqual([[
      'dlc:daoyuan.snow',
      'mod:pub_v1_0123456789abcdef0123456789abcdef.storm',
    ]]);
    expect(persistWorkshopDraftMutation).toHaveBeenCalledExactlyOnceWith(
      transaction,
      expect.objectContaining({ actor, draftId, expectedRevision: 0 }),
    );
    const [, record] = persistWorkshopDraftMutation.mock.calls[0]!;
    expect(record.reduce(createBlankAuthoringDraft('Snow'))).toMatchObject({
      draft: {
        dependencies: command.data.dependencies,
        conflicts: command.data.conflicts,
      },
      changedSlices: [{ kind: 'relations', itemKey: '' }],
    });
  });

  it('allows unchanged retired relations during migration but rejects adding one', async () => {
    const dependencies = { 'daoyuan.realm.xuantian': '^5.2.0' };
    const migrating = { ...command, data: { ...command.data, dependencies } };
    const options = { relationCatalog: { areAvailableTargets: async () => true } };
    persistWorkshopDraftMutation.mockImplementationOnce((_transaction, record) => Effect.sync(() => {
      const mutation = record.reduce({
        ...createBlankAuthoringDraft('Snow'),
        dependencies: { ...dependencies, 'daoyuan.realm.other': '*' },
      });
      return {
        ok: true as const,
        value: { savedDraft: { draftId, revision: 1, changed: true, payloadBytes: 512 }, result: mutation.result },
      };
    }));
    await expect(updateWorkshopDraftRelations(actor, transaction, migrating, options)).resolves.toMatchObject({ revision: 1 });
    await expect(updateWorkshopDraftRelations(actor, transaction, migrating, options))
      .rejects.toMatchObject({ code: 'RELATION_TARGET_UNAVAILABLE' });
  });

  it('rejects an unavailable target without mutating the Draft', async () => {
    await expect(updateWorkshopDraftRelations(actor, transaction, command, {
      relationCatalog: { areAvailableTargets: async () => false },
    })).rejects.toMatchObject({ code: 'RELATION_TARGET_UNAVAILABLE' });
    expect(persistWorkshopDraftMutation).not.toHaveBeenCalled();
  });

  it('maps a stale persistence result to the revision conflict', async () => {
    persistWorkshopDraftMutation.mockReturnValueOnce(Effect.succeed({ ok: false, code: 'DRAFT_REVISION_CONFLICT' }));

    await expect(updateWorkshopDraftRelations(actor, transaction, command, {
      relationCatalog: { areAvailableTargets: async () => true },
    })).rejects.toMatchObject({ code: 'DRAFT_REVISION_CONFLICT' });
  });
});
