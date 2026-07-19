import { describe, expect, it, jest } from '@jest/globals';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import { WorkshopReviewError } from '@/modules/review/domain';
import { buildReleaseImageBlobPathname } from '@/platform/blob';

import type { ReviewSubmissionAssetRead } from './persistence';
import {
  createWorkshopReviewRequestService,
  type WorkshopApprovalPublicationDispatcher,
} from './request-service';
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
const releasePublicationId = '019b1022-8a8e-7a86-96e8-3d458ac37104';
const noOpDispatcher: WorkshopApprovalPublicationDispatcher = Object.freeze({
  dispatchRegisteredAttempt: async () => undefined,
});

const approvedDecision = {
  decisionId: '019b1022-8a8e-7a86-96e8-3d458ac37105',
  submissionId,
  packageRecordId: '019b1022-8a8e-7a86-96e8-3d458ac37106',
  workItemId: '019b1022-8a8e-7a86-96e8-3d458ac37107',
  snapshotId: '019b1022-8a8e-7a86-96e8-3d458ac37108',
  snapshotHash: 'a'.repeat(64),
  validationRunId: '019b1022-8a8e-7a86-96e8-3d458ac37109',
  rulesetVersion: 'review-v1',
  rulesetManifestHash: 'b'.repeat(64),
  reportHash: 'c'.repeat(64),
  contentHash: 'd'.repeat(64),
  packageId: `mod:${actor.publisherId}.snow`,
  version: '1.0.0',
  reviewerProfileId: actor.profileId,
  reviewerEffectiveRole: 'moderator' as const,
  detailsHash: 'e'.repeat(64),
  decidedAt: '2026-07-19T00:00:00.000Z',
  outcome: 'approved' as const,
  note: null,
  releasePublication: {
    releasePublicationId,
    status: 'pending' as const,
  },
};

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
  it('dispatches only a newly committed approval and keeps start failure pending', async () => {
    const events: string[] = [];
    const transaction = { active: false };
    const identity = {
      readActor: async () => actor,
      withExistingActor: async () => null,
      async withMutationActor(_request, mutation) {
        events.push('transaction:start');
        transaction.active = true;
        const decision = await mutation(actor, transaction);
        transaction.active = false;
        events.push('transaction:commit');
        return {
          actor,
          created: false as const,
          lookupKeyRotated: false,
          result: decision.status === 'commit' ? decision.value : undefined,
        } as never;
      },
    } satisfies WorkshopRequestIdentity<typeof transaction>;
    const dispatcher = {
      async dispatchRegisteredAttempt(publicationId) {
        expect(transaction.active).toBe(false);
        expect(publicationId).toBe(releasePublicationId);
        events.push('workflow:start');
        throw new Error('provider detail must not escape');
      },
    } satisfies WorkshopApprovalPublicationDispatcher;
    const service = createWorkshopReviewRequestService(
      identity,
      reviewServiceMock({
        async decide() {
          expect(transaction.active).toBe(true);
          events.push('approval:persist');
          return { decision: approvedDecision, changed: true };
        },
      }),
      dispatcher,
    );

    await expect(service.decide(request, {
      schemaVersion: 1,
      data: {
        submissionId,
        expectedSnapshotHash: approvedDecision.snapshotHash,
        note: null,
      },
    })).resolves.toEqual({ value: approvedDecision, changed: true });
    expect(events).toEqual([
      'transaction:start',
      'approval:persist',
      'transaction:commit',
      'workflow:start',
    ]);
  });

  it('does not turn a decision replay or rejection into an implicit publication retry', async () => {
    const dispatchRegisteredAttempt = jest.fn(async () => undefined);
    const identity = {
      readActor: async () => actor,
      withExistingActor: async () => null,
      async withMutationActor(_request, mutation) {
        const decision = await mutation(actor, { active: true });
        return {
          actor,
          created: false as const,
          lookupKeyRotated: false,
          result: decision.status === 'commit' ? decision.value : undefined,
        } as never;
      },
    } satisfies WorkshopRequestIdentity<{ active: boolean }>;
    const service = createWorkshopReviewRequestService(
      identity,
      reviewServiceMock({
        decide: async () => ({ decision: approvedDecision, changed: false }),
      }),
      { dispatchRegisteredAttempt },
    );

    await service.decide(request, {
      schemaVersion: 1,
      data: {
        submissionId,
        expectedSnapshotHash: approvedDecision.snapshotHash,
        note: null,
      },
    });
    expect(dispatchRegisteredAttempt).not.toHaveBeenCalled();
  });

  it('closes the identity transaction before reading Blob preview bytes', async () => {
    const events: string[] = [];
    const transaction = { active: false };
    const pathname = buildReleaseImageBlobPathname({
      packageRecordId: approvedDecision.packageRecordId,
      version: approvedDecision.version,
      sha256: 'a'.repeat(64),
    });
    const url = `https://workshop-preview.public.blob.example.test/${pathname}`;
    const descriptor = {
      submissionId,
      assetId,
      source: {
        kind: 'inherited_release' as const,
        environment: 'preview' as const,
        releaseId: '019b1022-8a8e-7a86-96e8-3d458ac37104',
        assetId,
        access: 'public' as const,
        storeIdentity: 'workshop-preview-blob-public' as const,
        pathname,
        url,
        downloadUrl: `${url}?download=1`,
        etag: 'review-preview-etag',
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
    }), noOpDispatcher);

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
    }), noOpDispatcher);

    await expect(service.acquireClaim(request, {
      schemaVersion: 1,
      data: { submissionId, expectedSnapshotHash: 'a'.repeat(64) },
    })).rejects.toMatchObject({ code: 'REVIEW_CLAIM_CONFLICT' });
    expect(rolledBack).toBe(true);
    expect(committed).toBe(false);
  });
});
