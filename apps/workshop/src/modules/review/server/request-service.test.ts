import { describe, expect, it, vi } from 'vitest';

import type { WorkshopActor } from '@/modules/identity/domain';
import type { WorkshopRequestIdentity } from '@/modules/identity/server';
import { readAuthSessionRuntimeConfig } from '@daoyuan/auth/session/config';
import { createDiscordSessionToken } from '@daoyuan/auth/session/server';
import {
  createRejectedRevisionCommandSchemaV1,
  WorkshopReviewError,
} from '@/modules/review/domain';
import { buildReleaseImageBlobPathname } from '@/platform/blob';

import type { ReviewSubmissionAssetRead } from './persistence';
import {
  createWorkshopReviewRequestService,
  type WorkshopApprovalPublicationDispatcher,
} from './request-service';
import {
  projectAuthorSubmissionRejectionTransport,
  projectReviewMutationToken,
} from './transport';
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
const sessionEnvironment = Object.freeze({
  VERCEL_ENV: 'development',
  DAOYUAN_AUTH_SESSION_SECRET: Buffer.alloc(32, 8).toString('base64'),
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

const approvedDecisionTransport = {
  reviewer: { role: 'moderator', label: '审核员' },
  decidedAt: approvedDecision.decidedAt,
  outcome: 'approved',
  note: null,
  releasePublication: approvedDecision.releasePublication,
} as const;
const mutationToken = projectReviewMutationToken(approvedDecision);
const mutationDetail = {
  submission: {
    submissionId,
    snapshotHash: approvedDecision.snapshotHash,
  },
} as never;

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
  it('distinguishes a missing verified session from a verified account without a profile', async () => {
    const identity = {
      readActor: async () => null,
      withExistingActor: async () => null,
      withMutationActor: async () => {
        throw new Error('Unexpected mutation');
      },
    } satisfies WorkshopRequestIdentity<object>;
    const service = createWorkshopReviewRequestService(
      identity,
      reviewServiceMock({}),
      noOpDispatcher,
    );
    const query = {
      schemaVersion: 1 as const,
      data: { packageType: 'all' as const, cursor: null, limit: 30 },
    };

    await expect(service.listQueue(request, query, sessionEnvironment))
      .rejects.toMatchObject({ code: 'AUTHENTICATION_REQUIRED' });

    const { token } = await createDiscordSessionToken({
      id: '123456789012345678',
      username: 'reader',
      displayName: 'Reader',
      avatarHash: null,
    }, readAuthSessionRuntimeConfig(sessionEnvironment), new Date('2026-08-12T00:00:00Z'));
    const authenticatedRequest = new Request(request.url, {
      headers: { Cookie: `daoyuan-embed-session-development=${token}` },
    });

    await expect(service.listQueue(authenticatedRequest, query, sessionEnvironment))
      .rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('projects the full browser-safe diff only through the explicit read service', async () => {
    const transaction = { active: false };
    const identity = {
      readActor: async () => actor,
      async withExistingActor(_request, callback) {
        transaction.active = true;
        try {
          return {
            actor,
            created: false as const,
            lookupKeyRotated: false,
            result: await callback(actor, transaction),
          };
        } finally {
          transaction.active = false;
        }
      },
      withMutationActor: async () => {
        throw new Error('Unexpected mutation');
      },
    } satisfies WorkshopRequestIdentity<typeof transaction>;
    const packageName = `${actor.publisherId}.snow`;
    const rawDiff = {
      isInitialRelease: true,
      baselinePackage: null,
      currentPackage: {
        type: 'mod' as const,
        id: `mod:${packageName}`,
        name: packageName,
        version: '1.0.0',
        displayName: 'Snow',
        publisherId: actor.publisherId,
      },
      packageChanges: [{
        kind: 'added' as const,
        pointer: '/displayName',
        after: 'Snow',
      }],
      relationChanges: [],
      entryChanges: [],
      assetChanges: [],
      readmeChange: null,
      styleChanges: [],
      summary: {
        packageFieldChanges: 1,
        relationChanges: 0,
        entryChanges: 0,
        assetChanges: 0,
        textFileChanges: 0,
      },
    };
    const getDiff = vi.fn(async () => rawDiff);
    const service = createWorkshopReviewRequestService(
      identity,
      reviewServiceMock({ getDiff }),
      noOpDispatcher,
    );

    const result = await service.getDiff(request, {
      schemaVersion: 1,
      data: { submissionId },
    });

    expect(getDiff).toHaveBeenCalledWith(actor, transaction, submissionId);
    expect(result.packageChanges).toEqual(rawDiff.packageChanges);
    expect(result.sections.packageChanges).toEqual({
      totalCount: 1,
      visibleCount: 1,
      truncated: false,
    });
  });

  it('translates an opaque author CAS token inside one mutation transaction', async () => {
    const transaction = { active: false };
    const rejection = {
      decisionId: approvedDecision.decisionId,
      submissionId,
      packageRecordId: approvedDecision.packageRecordId,
      workItemId: approvedDecision.workItemId,
      snapshotId: approvedDecision.snapshotId,
      snapshotHash: approvedDecision.snapshotHash,
      validationRunId: approvedDecision.validationRunId,
      rulesetVersion: approvedDecision.rulesetVersion,
      rulesetManifestHash: approvedDecision.rulesetManifestHash,
      reportHash: approvedDecision.reportHash,
      contentHash: approvedDecision.contentHash,
      packageId: approvedDecision.packageId,
      version: approvedDecision.version,
      reason: 'Clarify the summary.',
      feedback: [],
      decidedAt: approvedDecision.decidedAt,
    };
    const revision = {
      revisedFromSubmissionId: submissionId,
      packageRecordId: approvedDecision.packageRecordId,
      workItemId: '019b1022-8a8e-7a86-96e8-3d458ac37110',
      draftId: '019b1022-8a8e-7a86-96e8-3d458ac37111',
      revision: 0 as const,
      reason: rejection.reason,
      feedback: [],
      createdAt: '2026-07-19T00:01:00.000Z',
    };
    const identity = {
      readActor: async () => actor,
      withExistingActor: async () => null,
      async withMutationActor(_request, mutation) {
        transaction.active = true;
        try {
          const result = await mutation(actor, transaction);
          return {
            actor,
            created: false as const,
            lookupKeyRotated: false,
            result: result.status === 'commit' ? result.value : undefined,
          } as never;
        } finally {
          transaction.active = false;
        }
      },
    } satisfies WorkshopRequestIdentity<typeof transaction>;
    const createRejectedRevision = vi.fn<
      WorkshopReviewService<typeof transaction>['createRejectedRevision']
    >(async (_actor, _transaction, command) => {
      expect(transaction.active).toBe(true);
      expect(createRejectedRevisionCommandSchemaV1.parse(command)
        .data.expectedSnapshotHash).toBe(rejection.snapshotHash);
      return { value: revision, changed: true };
    });
    const service = createWorkshopReviewRequestService(
      identity,
      reviewServiceMock({
        getRejection: async () => rejection,
        createRejectedRevision,
      }),
      noOpDispatcher,
    );
    const token = projectAuthorSubmissionRejectionTransport(rejection)
      .revisionCasToken;

    const result = await service.createRejectedRevision(request, {
      schemaVersion: 1,
      data: { submissionId, revisionCasToken: token },
    });

    expect(result).toEqual({
      value: { draftId: revision.draftId },
      changed: true,
    });
    expect(JSON.stringify(result)).not.toContain('snapshotHash');
    expect(JSON.stringify(result)).not.toContain('packageRecordId');
    expect(JSON.stringify(result)).not.toContain('workItemId');

    const staleToken = projectAuthorSubmissionRejectionTransport({
      ...rejection,
      snapshotHash: 'f'.repeat(64),
    }).revisionCasToken;
    await expect(service.createRejectedRevision(request, {
      schemaVersion: 1,
      data: { submissionId, revisionCasToken: staleToken },
    })).rejects.toMatchObject({
      code: 'REVIEW_REVISION_CONFLICT',
    });
    expect(createRejectedRevision).toHaveBeenCalledTimes(1);
  });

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
        getSubmission: async () => mutationDetail,
        async decide() {
          expect(transaction.active).toBe(true);
          events.push('approval:persist');
          return { decision: approvedDecision, changed: true };
        },
      }),
      dispatcher,
    );

    const result = await service.decide(request, {
      schemaVersion: 1,
      data: {
        submissionId,
        mutationToken,
        note: null,
      },
    });
    expect(result).toEqual({ value: approvedDecisionTransport, changed: true });
    expect(JSON.stringify(result)).not.toContain('profileId');
    expect(events).toEqual([
      'transaction:start',
      'approval:persist',
      'transaction:commit',
      'workflow:start',
    ]);
  });

  it('does not turn a decision replay or rejection into an implicit publication retry', async () => {
    const dispatchRegisteredAttempt = vi.fn(async () => undefined);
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
        getSubmission: async () => mutationDetail,
        decide: async () => ({ decision: approvedDecision, changed: false }),
      }),
      { dispatchRegisteredAttempt },
    );

    await service.decide(request, {
      schemaVersion: 1,
      data: {
        submissionId,
        mutationToken,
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
    const prepareAssetPreview = vi.fn(async () => {
      events.push('descriptor');
      expect(transaction.active).toBe(true);
      return descriptor;
    });
    const openAssetPreview = vi.fn<
      WorkshopReviewService<{ active: boolean }>['openAssetPreview']
    >(async () => {
      events.push('blob:read');
      expect(transaction.active).toBe(false);
      return {
        stream: new Blob([new Uint8Array([1, 2, 3, 4])]).stream(),
        metadata: { size: 4, contentType: 'image/webp' as const },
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
    expect(openAssetPreview).toHaveBeenCalledWith(descriptor, {
      signal: request.signal,
    });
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
      getSubmission: async () => mutationDetail,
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
      data: { submissionId, mutationToken },
    })).rejects.toMatchObject({ code: 'REVIEW_CLAIM_CONFLICT' });
    expect(rolledBack).toBe(true);
    expect(committed).toBe(false);
  });
});
