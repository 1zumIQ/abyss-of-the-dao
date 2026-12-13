import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@daoyuan/workshop-governance/identity/domain';
import type { WorkshopDatabaseTransaction } from '@daoyuan/database/workshop/contract';

import {
  createWorkshopNextVersionDraft,
  deleteWorkshopUnpublishedPackage,
} from './package-mutations';

const persistence = vi.hoisted(() => ({
  persistNextVersionDraft: vi.fn(),
  persistUnpublishedPackageDeletion: vi.fn(),
  schedulePrivateImageGcHandoffs: vi.fn(),
}));

// The mocked operations are Effects; each mock's Promise becomes one step.
vi.mock('./drizzle-persistence', async () => {
  const { awaitPort } = await import('@daoyuan/effect-kit/ports');
  return Object.fromEntries(Object.entries(persistence).map(([name, mock]) => [
    name,
    (...args: unknown[]) => awaitPort(mock(...args)),
  ]));
});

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
const transaction = Object.freeze({ kind: 'transaction' }) as unknown as WorkshopDatabaseTransaction;

beforeEach(() => {
  persistence.schedulePrivateImageGcHandoffs.mockReset().mockResolvedValue([]);
});

describe('Workshop package mutations', () => {
  it.each([
    { packageType: 'MOD', currentActor: actor, packageId: `mod:${publisherId}.snow` },
    {
      packageType: 'DLC',
      currentActor: { ...actor, roles: ['admin'] } satisfies WorkshopActor,
      packageId: 'dlc:daoyuan.snow',
    },
  ])('creates a $packageType next-version Draft from a server-selected release lineage', async ({
    currentActor, packageId,
  }) => {
    persistence.persistNextVersionDraft.mockReset().mockImplementation(
      async (_transaction, record) => ({
        ok: true,
        value: {
          packageRecordId: record.packageRecordId,
          packageId,
          workItemId: record.workItemId,
          draftId: record.draftId,
          revision: 0,
          baseReleaseId: '01890d57-02d8-7cc1-98a1-123456789ab9',
          baseVersion: '1.2.3',
        },
      }),
    );
    const generateId = vi.fn<() => string>()
      .mockReturnValueOnce(ids[1])
      .mockReturnValueOnce(ids[2]);

    await expect(createWorkshopNextVersionDraft(currentActor, transaction, {
      schemaVersion: 1,
      data: { clientRequestId, packageRecordId: ids[0] },
    }, generateId)).resolves.toMatchObject({
      packageRecordId: ids[0],
      packageId,
      workItemId: ids[1],
      draftId: ids[2],
      baseVersion: '1.2.3',
    });
    expect(persistence.persistNextVersionDraft).toHaveBeenCalledWith(transaction, {
      actor: currentActor,
      packageRecordId: ids[0],
      clientRequestId,
      creationCommandHash: expect.stringMatching(/^[0-9a-f]{64}$/u),
      workItemId: ids[1],
      draftId: ids[2],
    });
  });

  it('prepares a durable cleanup handoff identity before hard-deleting a package', async () => {
    persistence.persistUnpublishedPackageDeletion.mockReset().mockImplementation(
      async (_transaction, record) => ({
        ok: true,
        value: {
          response: {
            packageRecordId: record.packageRecordId,
            releasedSlug: true,
            reclaimedDraftBytes: 256,
            cleanupBatchIds: [record.cleanupBatchId],
          },
          cleanupOutboxId: record.cleanupOutboxId,
          participantOutboxIds: [ids[0]],
          gcHandoffs: [],
        },
      }),
    );
    const generatedIds = [ids[1], ids[2]][Symbol.iterator]();
    const generateCleanupRecordId = () => ids[0];
    const participant = vi.fn(async () => []);

    await expect(deleteWorkshopUnpublishedPackage(actor, transaction, {
      schemaVersion: 1,
      data: { packageRecordId: ids[0] },
    }, {
      generateId: () => generatedIds.next().value!,
      generateCleanupRecordId,
      now: () => new Date('2026-07-19T01:00:00.000Z'),
      participant,
    })).resolves.toEqual({
      response: expect.objectContaining({ cleanupBatchIds: [ids[1]] }),
      // The participant's outboxes are handed off after commit with the others.
      cleanupOutboxIds: [ids[2], ids[0]],
    });
    expect(persistence.persistUnpublishedPackageDeletion).toHaveBeenCalledWith(transaction, {
      actor,
      packageRecordId: ids[0],
      cleanupBatchId: ids[1],
      cleanupOutboxId: ids[2],
      requestedAt: '2026-07-19T01:00:00.000Z',
    }, generateCleanupRecordId, participant);
  });
});
