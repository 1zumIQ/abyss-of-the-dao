import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import { WorkshopReviewError } from '@/modules/review/domain';

import type { ReviewSubmissionAssetRead } from './persistence';
import { createWorkshopReviewRequestService } from './request-service';
import type { WorkshopReviewService } from './service';

const actor: WorkshopActor = {
  profileId: '019b1022-8a8e-7a86-96e8-3d458ac37101',
  publisherId: `pub_v1_${'a'.repeat(32)}`,
  status: 'active',
  roles: ['moderator'],
};
const submissionId = '019b1022-8a8e-7a86-96e8-3d458ac37102';
const assetId = 'asset_019b1022-8a8e-7a86-96e8-3d458ac37103';
const request = new Request('https://example.test/workshop/api/review');

function reviewServiceMock(
  overrides: Partial<WorkshopReviewService<{ active: boolean }>>,
): WorkshopReviewService<{ active: boolean }> {
  const unused = async () => {
    throw new Error('Unexpected review service operation');
  };
  return {
    listQueue: unused,
    getSubmission: unused,
    getDiff: unused,
    getRejection: unused,
    acquireClaim: unused,
    releaseClaim: unused,
    decide: unused,
    approveSubmission: unused,
    rejectSubmission: unused,
    createRejectedRevision: unused,
    prepareAssetPreview: unused,
    openAssetPreview: unused,
    ...overrides,
  } as WorkshopReviewService<{ active: boolean }>;
}

describe('Workshop review request transaction boundaries', () => {
  it('closes the identity transaction before reading Blob preview bytes', async () => {
    const events: string[] = [];
    const transaction = { active: false };
    const descriptor = {
      submissionId,
      assetId,
      source: {
        kind: 'inherited_release' as const,
        environment: 'preview' as const,
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
        assetId,
        access: 'public' as const,
        pathname: null,
        etag: null,
        blobId: `sha256:${'a'.repeat(64)}`,
        sha256: 'a'.repeat(64),
        mimeType: 'image/webp' as const,
        byteLength: 4,
        width: 1,
        height: 1,
      },
    } satisfies ReviewSubmissionAssetRead;
    const identity = {
      readActor: async () => actor,
      async withExistingActor(_request, callback) {
        events.push('transaction:start');
        transaction.active = true;
        const result = await callback(actor, transaction);
        transaction.active = false;
        events.push('transaction:end');
        return {
          actor,
          created: false as const,
          lookupKeyRotated: false,
          result,
        };
      },
      withMutationActor: async () => {
        throw new Error('Unexpected mutation');
      },
    } satisfies WorkshopRequestIdentity<typeof transaction>;
    const prepareAssetPreview = jest.fn(async () => {
      events.push('descriptor');
      expect(transaction.active).toBe(true);
      return descriptor;
    });
    const openAssetPreview = jest.fn(async () => {
      events.push('blob:read');
      expect(transaction.active).toBe(false);
      return {
        bytes: new Uint8Array([1, 2, 3, 4]),
        metadata: { size: 4, etag: 'etag', contentType: 'image/webp' as const },
      };
    });
    const service = createWorkshopReviewRequestService(identity, reviewServiceMock({
      prepareAssetPreview,
      openAssetPreview,
    }));

    await service.getAssetPreview(request, {
      schemaVersion: 1,
      data: { submissionId, assetId },
    });
    expect(events).toEqual([
      'transaction:start',
      'descriptor',
      'transaction:end',
      'blob:read',
    ]);
  });

  it('throws a persistence failure inside the mutation callback so identity rolls back', async () => {
    let committed = false;
    let rolledBack = false;
    const transaction = { active: false };
    const identity = {
      readActor: async () => actor,
      withExistingActor: async () => null,
      async withMutationActor(_request, mutation) {
        transaction.active = true;
        try {
          const decision = await mutation(actor, transaction);
          committed = decision.status === 'commit';
          return {
            actor,
            created: false,
            lookupKeyRotated: false,
            result: decision.status === 'commit' ? decision.value : undefined,
          } as never;
        } catch (error) {
          rolledBack = true;
          throw error;
        } finally {
          transaction.active = false;
        }
      },
    } satisfies WorkshopRequestIdentity<typeof transaction>;
    const service = createWorkshopReviewRequestService(identity, reviewServiceMock({
      acquireClaim: async () => {
        expect(transaction.active).toBe(true);
        throw new WorkshopReviewError(
          'REVIEW_CLAIM_CONFLICT',
          'The review claim conflicts',
        );
      },
    }));

    await expect(service.acquireClaim(request, {
      schemaVersion: 1,
      data: { submissionId, expectedSnapshotHash: 'a'.repeat(64) },
    })).rejects.toMatchObject({ code: 'REVIEW_CLAIM_CONFLICT' });
    expect(rolledBack).toBe(true);
    expect(committed).toBe(false);
  });
});
